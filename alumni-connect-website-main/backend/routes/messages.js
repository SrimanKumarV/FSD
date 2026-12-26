const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { protect, verified } = require('../middleware/auth');
const Message = require('../models/Message');
const User = require('../models/User');
const ChatGroup = require('../models/ChatGroup');
const ConversationPreference = require('../models/ConversationPreference');
const Notification = require('../models/Notification');
const sendEmail = require('../utils/sendEmail');
const { getBlockRelationship } = require('../utils/blockHelper');
const CallRecord = require('../models/CallRecord');
const { revokeLiveKitParticipant } = require('./calls');

const ChatGroupModel = ChatGroup;
const EDIT_WINDOW_MS = 15 * 60 * 1000;

const canAccessMessage = async (userId, message) => {
  if (!message) return false;
  if (message.isGlobal) return true;
  if (message.groupId) {
    const group = await ChatGroupModel.findById(message.groupId).select('admin admins members');
    if (!group) return false;
    return group.isGroupMember(userId);
  }
  return String(message.sender) === String(userId) || String(message.receiver) === String(userId);
};

const emitToMessageParticipants = async (req, message, event, payload) => {
  const io = req.app.get('io');
  if (!io || !message) return;
  if (message.isGlobal) {
    io.emit(event, payload);
    return;
  }
  if (message.groupId) {
    const group = await ChatGroupModel.findById(message.groupId).select('admin admins members');
    if (group) {
      const targets = new Set([
        ...(group.admin ? [String(group.admin)] : []),
        ...(group.admins || []).map(a => String(a)),
        ...group.members.map(m => String(m))
      ]);
      targets.forEach((uid) => io.to(uid).emit(event, payload));
    }
    return;
  }
  if (message.receiver) io.to(String(message.receiver)).emit(event, payload);
  if (message.sender) io.to(String(message.sender)).emit(event, payload);
};

const populateGroup = (query) => query
  .populate('members', 'name photo email role')
  .populate('admin', 'name photo email role')
  .populate('admins', 'name photo email role');

// @desc    Get global conversation messages
// @route   GET /api/messages/global
// @access  Private
router.get('/global', protect, async (req, res) => {
  try {
    const parsedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (parsedPage - 1) * parsedLimit;

    const filter = {
      isGlobal: true,
      deletedFor: { $ne: req.user.id }
    };
    const [messages, total] = await Promise.all([
      Message.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parsedLimit)
        .populate('sender', 'name photo role')
        .populate('replyTo', 'content sender messageType metadata'),
      Message.countDocuments(filter)
    ]);

    res.json({
      messages,
      hasMore: skip + messages.length < total,
      page: parsedPage
    });
  } catch (error) {
    console.error('Error fetching global conversation:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get conversation messages with pagination, pinned messages & preferences
// @route   GET /api/messages/conversation/:userId
// @access  Private
router.get('/conversation/:userId', protect, async (req, res) => {
  try {
    const userId = String(req.params.userId);
    const parsedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));

    let blockState = { blockedByViewer: false, blockedByTarget: false };
    let groupDoc = null;
    if (userId.startsWith('group_')) {
      const groupId = userId.replace('group_', '');
      groupDoc = await populateGroup(ChatGroup.findById(groupId));
      if (!groupDoc) {
        return res.status(404).json({ message: 'Group not found' });
      }
      if (!groupDoc.isGroupMember(req.user.id)) {
        return res.status(403).json({ message: 'Not a member of this group' });
      }
    } else {
      const targetUser = await User.findById(userId);
      if (!targetUser) {
        return res.status(404).json({ message: 'User not found' });
      }
      blockState = await getBlockRelationship(req.user, targetUser);
    }

    const conversationId = userId.startsWith('group_')
      ? userId
      : Message.generateConversationId(req.user.id, userId);

    const [messages, total, pinnedMessages, preference] = await Promise.all([
      Message.findConversation(req.user.id, userId, parsedPage, parsedLimit),
      Message.countDocuments({ conversationId, deletedFor: { $ne: req.user.id } }),
      Message.find({ conversationId, isPinned: true, 'metadata.isDeleted': false })
        .sort({ pinnedAt: -1 })
        .limit(5)
        .populate('sender', 'name photo role'),
      ConversationPreference.findOne({ user: req.user.id, conversationId })
    ]);

    res.json({
      messages,
      pinnedMessages,
      preferences: preference || null,
      group: groupDoc || undefined,
      blockedByMe: blockState.blockedByViewer,
      blockedByOther: blockState.blockedByTarget,
      hasMore: ((parsedPage - 1) * parsedLimit) + messages.length < total,
      page: parsedPage
    });
  } catch (error) {
    console.error('Error fetching conversation:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Start chat by email
// @route   POST /api/messages/start-chat
// @access  Private
router.post('/start-chat', protect, [
  body('email').isEmail().withMessage('Valid email is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email } = req.body;
    const targetUser = await User.findOne({ email: String(email).toLowerCase().trim() })
      .select('name email photo role isOnline status lastSeen');

    if (!targetUser) {
      return res.status(404).json({ message: 'User not found with that email' });
    }

    if (targetUser._id.toString() === req.user.id) {
      return res.status(400).json({ message: 'Cannot start chat with yourself' });
    }

    res.json({ targetUser });
  } catch (error) {
    console.error('Error starting chat:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Create a new group chat
// @route   POST /api/messages/group
// @access  Private
router.post('/group', protect, [
  body('name').trim().notEmpty().withMessage('Group name is required'),
  body('emails').isArray({ min: 1 }).withMessage('At least one member email is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, emails, description, avatar, announcementMode } = req.body;
    const normalizedEmails = emails.map(e => String(e).toLowerCase().trim()).filter(Boolean);
    const users = await User.find({ email: { $in: normalizedEmails } }).select('_id');
    const membersIds = users.map(u => u._id.toString());
    const uniqueMembers = [...new Set([...membersIds, req.user.id])];

    const group = new ChatGroup({
      name,
      description,
      ...(avatar ? { avatar: String(avatar) } : {}),
      announcementMode: Boolean(announcementMode),
      admin: req.user.id,
      admins: [req.user.id],
      members: uniqueMembers,
      inviteCode: crypto.randomBytes(6).toString('hex')
    });

    await group.save();
    await group.populate('members', 'name photo email role');
    await group.populate('admin', 'name photo email role');
    await group.populate('admins', 'name photo email role');

    const io = req.app.get('io');
    if (io) {
      uniqueMembers.forEach(uid => io.to(String(uid)).emit('group:updated', { group }));
    }

    res.status(201).json({ group });
  } catch (error) {
    console.error('Error creating group:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Update group settings (name, description, avatar, announcementMode)
// @route   PUT /api/messages/group/:groupId
// @access  Private (Group Admin)
router.put('/group/:groupId', protect, async (req, res) => {
  try {
    const group = await ChatGroup.findById(String(req.params.groupId));
    if (!group) return res.status(404).json({ message: 'Group not found' });
    if (!group.isGroupAdmin(req.user.id)) {
      return res.status(403).json({ message: 'Only group admins can update group settings' });
    }

    if (typeof req.body.name === 'string' && req.body.name.trim()) {
      group.name = req.body.name.trim().slice(0, 50);
    }
    if (typeof req.body.description === 'string') {
      group.description = req.body.description.trim().slice(0, 300);
    }
    if (typeof req.body.avatar === 'string' && req.body.avatar.trim()) {
      group.avatar = req.body.avatar.trim();
    }
    if (typeof req.body.announcementMode === 'boolean') {
      group.announcementMode = req.body.announcementMode;
    }

    await group.save();
    await group.populate('members', 'name photo email role');
    await group.populate('admin', 'name photo email role');
    await group.populate('admins', 'name photo email role');

    const io = req.app.get('io');
    if (io) {
      group.members.forEach(m => io.to(String(m._id || m)).emit('group:updated', { group }));
    }

    res.json({ group });
  } catch (error) {
    console.error('Error updating group:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Generate or revoke group invite link code
// @route   POST /api/messages/group/:groupId/invite
// @access  Private (Group Admin)
router.post('/group/:groupId/invite', protect, async (req, res) => {
  try {
    const group = await ChatGroup.findById(String(req.params.groupId));
    if (!group) return res.status(404).json({ message: 'Group not found' });
    if (!group.isGroupAdmin(req.user.id)) {
      return res.status(403).json({ message: 'Only group admins can manage invite links' });
    }

    if (req.body.revoke) {
      group.inviteCode = undefined;
    } else {
      group.inviteCode = crypto.randomBytes(8).toString('hex');
    }

    await group.save();
    await group.populate('members', 'name photo email role');
    await group.populate('admin', 'name photo email role');
    await group.populate('admins', 'name photo email role');

    res.json({ group, inviteCode: group.inviteCode || null });
  } catch (error) {
    console.error('Error managing group invite:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Join a group via invite code
// @route   POST /api/messages/group/join/:inviteCode
// @access  Private
router.post('/group/join/:inviteCode', protect, async (req, res) => {
  try {
    const inviteCode = String(req.params.inviteCode || '').trim();
    if (!inviteCode) return res.status(400).json({ message: 'Invite code required' });

    const group = await ChatGroup.findOne({ inviteCode });
    if (!group) return res.status(404).json({ message: 'Invalid or revoked group invite link' });

    if (!group.members.some(m => String(m) === String(req.user.id))) {
      group.members.push(req.user.id);
      await group.save();
    }

    await group.populate('members', 'name photo email role');
    await group.populate('admin', 'name photo email role');
    await group.populate('admins', 'name photo email role');

    const io = req.app.get('io');
    if (io) {
      group.members.forEach(m => io.to(String(m._id || m)).emit('group:updated', { group }));
    }

    res.json({ group, conversationId: `group_${group._id}` });
  } catch (error) {
    console.error('Error joining group via invite:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Promote member to group admin
// @route   POST /api/messages/group/:groupId/admins
// @access  Private (Group Admin)
router.post('/group/:groupId/admins', protect, async (req, res) => {
  try {
    const memberId = String(req.body.userId || '').trim();
    const group = await ChatGroup.findById(String(req.params.groupId));
    if (!group) return res.status(404).json({ message: 'Group not found' });
    if (!group.isGroupAdmin(req.user.id)) {
      return res.status(403).json({ message: 'Only group admins can promote members' });
    }
    if (!group.isGroupMember(memberId)) {
      return res.status(400).json({ message: 'User must be a member of the group first' });
    }

    group.admins = group.admins || [];
    if (!group.admins.some(a => String(a) === memberId)) {
      group.admins.push(memberId);
      await group.save();
    }

    await group.populate('members', 'name photo email role');
    await group.populate('admin', 'name photo email role');
    await group.populate('admins', 'name photo email role');

    const io = req.app.get('io');
    if (io) {
      group.members.forEach(m => io.to(String(m._id || m)).emit('group:updated', { group }));
    }

    res.json({ group });
  } catch (error) {
    console.error('Error promoting group admin:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Demote co-admin (Primary creator cannot be demoted)
// @route   DELETE /api/messages/group/:groupId/admins/:memberId
// @access  Private (Group Admin)
router.delete('/group/:groupId/admins/:memberId', protect, async (req, res) => {
  try {
    const memberId = String(req.params.memberId);
    const group = await ChatGroup.findById(String(req.params.groupId));
    if (!group) return res.status(404).json({ message: 'Group not found' });
    if (!group.isGroupAdmin(req.user.id)) {
      return res.status(403).json({ message: 'Only group admins can demote admins' });
    }
    if (String(group.admin) === memberId) {
      return res.status(400).json({ message: 'Primary group creator cannot be demoted' });
    }

    group.admins = (group.admins || []).filter(a => String(a) !== memberId);
    await group.save();
    await group.populate('members', 'name photo email role');
    await group.populate('admin', 'name photo email role');
    await group.populate('admins', 'name photo email role');

    const io = req.app.get('io');
    if (io) {
      group.members.forEach(m => io.to(String(m._id || m)).emit('group:updated', { group }));
    }

    res.json({ group });
  } catch (error) {
    console.error('Error demoting group admin:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Add participants to a group (Group Admin only)
// @route   POST /api/messages/group/:groupId/participants
// @access  Private (Group Admin)
router.post('/group/:groupId/participants', protect, async (req, res) => {
  try {
    const groupId = String(req.params.groupId);
    const group = await ChatGroup.findById(groupId);
    if (!group) {
      return res.status(404).json({ message: 'Group not found' });
    }
    if (!group.isGroupAdmin(req.user.id)) {
      return res.status(403).json({ message: 'Only the group admin can add participants' });
    }

    const emails = Array.isArray(req.body.emails)
      ? req.body.emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean)
      : [];
    const userIds = Array.isArray(req.body.userIds)
      ? req.body.userIds.map((id) => String(id).trim()).filter(Boolean)
      : [];

    if (emails.length === 0 && userIds.length === 0) {
      return res.status(400).json({ message: 'Provide at least one email or user ID' });
    }

    const usersToAdd = await User.find({
      $or: [
        ...(emails.length > 0 ? [{ email: { $in: emails } }] : []),
        ...(userIds.length > 0 ? [{ _id: { $in: userIds } }] : [])
      ]
    }).select('_id');

    if (usersToAdd.length === 0) {
      return res.status(404).json({ message: 'No matching users found' });
    }

    const existingIds = new Set(group.members.map((m) => String(m)));
    usersToAdd.forEach((u) => {
      if (!existingIds.has(String(u._id))) {
        group.members.push(u._id);
        existingIds.add(String(u._id));
      }
    });

    await group.save();
    await group.populate('members', 'name photo email role');
    await group.populate('admin', 'name photo email role');
    await group.populate('admins', 'name photo email role');

    const io = req.app.get('io');
    if (io) {
      group.members.forEach((m) => {
        io.to(String(m._id || m)).emit('group:updated', { group });
      });
    }

    res.json({ group });
  } catch (error) {
    console.error('Error adding group participants:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Remove a participant from a group (Group Admin or self leave)
// @route   DELETE /api/messages/group/:groupId/participants/:memberId
// @access  Private (Group Admin or self)
router.delete('/group/:groupId/participants/:memberId', protect, async (req, res) => {
  try {
    const groupId = String(req.params.groupId);
    const memberId = String(req.params.memberId);
    const group = await ChatGroup.findById(groupId);
    if (!group) {
      return res.status(404).json({ message: 'Group not found' });
    }

    const isAdmin = group.isGroupAdmin(req.user.id);
    const isSelfLeave = String(req.user.id) === memberId;
    if (!isAdmin && !isSelfLeave) {
      return res.status(403).json({ message: 'Only the group admin can remove participants' });
    }
    if (String(group.admin) === memberId) {
      return res.status(400).json({ message: 'Group admin cannot be removed from the group' });
    }

    group.members = group.members.filter((m) => String(m) !== memberId);
    group.admins = (group.admins || []).filter((a) => String(a) !== memberId);
    await group.save();
    await group.populate('members', 'name photo email role');
    await group.populate('admin', 'name photo email role');
    await group.populate('admins', 'name photo email role');

    const io = req.app.get('io');
    // Revoke removed participant from any active group LiveKit SFU room immediately
    await CallRecord.updateMany(
      { groupId: group._id, callType: 'group', status: 'connected' },
      { $pull: { participants: memberId } }
    ).catch(() => {});
    await revokeLiveKitParticipant(group._id, memberId).catch(() => {});

    if (io) {
      group.members.forEach((m) => {
        io.to(String(m._id || m)).emit('group:updated', { group });
      });
      io.to(memberId).emit('group:removed', { groupId: group._id });
    }

    res.json({ group });
  } catch (error) {
    console.error('Error removing group participant:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get media & document gallery for a conversation/group
// @route   GET /api/messages/group/:groupId/media
// @access  Private (Group Members or Conversation Participant)
router.get('/group/:groupId/media', protect, async (req, res) => {
  try {
    const targetId = String(req.params.groupId);
    let conversationId = targetId;

    if (!targetId.startsWith('group_')) {
      const group = await ChatGroup.findById(targetId).select('admin admins members');
      if (group) {
        if (!group.isGroupMember(req.user.id)) {
          return res.status(403).json({ message: 'Not a member of this group' });
        }
        conversationId = `group_${group._id}`;
      } else {
        conversationId = Message.generateConversationId(req.user.id, targetId);
      }
    } else {
      const group = await ChatGroup.findById(targetId.replace('group_', '')).select('admin admins members');
      if (!group) return res.status(404).json({ message: 'Group not found' });
      if (!group.isGroupMember(req.user.id)) {
        return res.status(403).json({ message: 'Not a member of this group' });
      }
    }

    const mediaMessages = await Message.find({
      conversationId,
      'metadata.isDeleted': false,
      deletedFor: { $ne: req.user.id },
      $or: [
        { 'attachments.0': { $exists: true } },
        { messageType: { $in: ['image', 'video', 'audio', 'file', 'link'] } }
      ]
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('sender', 'name photo');

    res.json({ items: mediaMessages });
  } catch (error) {
    console.error('Error fetching media gallery:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Send a message (REST fallback / attachments / voice notes / location / contacts)
// @route   POST /api/messages
// @access  Private
router.post('/', [protect, verified], [
  body('receiver').notEmpty().withMessage('Receiver is required'),
  body('content').trim().isLength({ min: 1, max: 5000 }).withMessage('Message content is required and must be under 5000 characters'),
  body('messageType').optional().isIn(['text', 'image', 'video', 'audio', 'file', 'link', 'location', 'contact', 'call-log']).withMessage('Invalid message type'),
  body('attachments').optional().isArray().withMessage('Attachments must be an array'),
  body('replyTo').optional({ nullable: true }).isMongoId().withMessage('Invalid reply message ID'),
  body('scheduledFor').optional().isISO8601().withMessage('Invalid scheduled date')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const {
      receiver,
      content,
      messageType = 'text',
      attachments,
      replyTo,
      scheduledFor,
      idempotencyKey,
      location,
      sharedContact,
      linkPreview,
      expiresInSeconds
    } = req.body;

    if (idempotencyKey) {
      const existing = await Message.findOne({ sender: req.user.id, idempotencyKey: String(idempotencyKey) })
        .populate('sender', 'name photo role')
        .populate('receiver', 'name photo role');
      if (existing) {
        return res.status(200).json({ message: existing, deduplicated: true });
      }
    }

    const expiresAt = expiresInSeconds && Number(expiresInSeconds) > 0
      ? new Date(Date.now() + Number(expiresInSeconds) * 1000)
      : undefined;

    if (receiver === 'global') {
      const message = new Message({
        sender: req.user.id,
        content,
        messageType,
        attachments,
        location,
        sharedContact,
        linkPreview,
        replyTo,
        idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
        conversationId: 'global',
        isGlobal: true,
        scheduledFor: scheduledFor ? new Date(scheduledFor) : undefined,
        isScheduled: !!scheduledFor
      });

      await message.save();
      await message.populate('sender', 'name photo role');
      await emitToMessageParticipants(req, message, 'message:received', { message: message.toJSON(), timestamp: new Date() });

      return res.status(201).json({ message });
    }

    if (String(receiver).startsWith('group_')) {
      const groupId = String(receiver).replace('group_', '');
      const group = await ChatGroup.findById(groupId);
      if (!group) return res.status(404).json({ message: 'Group not found' });
      if (!group.isGroupMember(req.user.id)) {
        return res.status(403).json({ message: 'Not authorized to post to this group' });
      }
      if (group.announcementMode && !group.isGroupAdmin(req.user.id)) {
        return res.status(403).json({ message: 'Only group admins can send messages in Announcement Mode' });
      }

      const message = new Message({
        sender: req.user.id,
        content,
        messageType,
        attachments,
        location,
        sharedContact,
        linkPreview,
        replyTo,
        groupId,
        idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
        expiresAt,
        conversationId: receiver,
        scheduledFor: scheduledFor ? new Date(scheduledFor) : undefined,
        isScheduled: !!scheduledFor
      });
      await message.save();
      await message.populate('sender', 'name photo role');

      const msgJson = message.toJSON();
      const io = req.app.get('io');
      if (io) {
        const targets = new Set([
          ...(group.admin ? [String(group.admin)] : []),
          ...(group.admins || []).map(a => String(a)),
          ...group.members.map(m => String(m))
        ]);
        targets.forEach((uid) => {
          io.to(uid).emit(uid === String(req.user.id) ? 'message:sent' : 'message:received', {
            message: msgJson,
            clientTempId: idempotencyKey,
            timestamp: new Date()
          });
        });
      }

      return res.status(201).json({ message });
    }

    // DM receiver verification
    const receiverUser = await User.findById(receiver);
    if (!receiverUser) {
      return res.status(404).json({ message: 'Receiver not found' });
    }

    if (String(receiver) === String(req.user.id)) {
      return res.status(400).json({ message: 'Cannot send message to yourself' });
    }

    const { blockedByViewer, blockedByTarget } = await getBlockRelationship(req.user, receiverUser);
    if (blockedByViewer) {
      return res.status(403).json({ message: 'You have blocked this user. Unblock them to send messages.' });
    }
    if (blockedByTarget) {
      return res.status(403).json({ message: 'You cannot send messages to this user.' });
    }

    const isConnected = receiverUser.connections && receiverUser.connections.includes(req.user.id);
    const isFollower = receiverUser.followers && receiverUser.followers.includes(req.user.id);
    const isFollowing = req.user.followers && req.user.followers.includes(receiverUser._id);
    const isAdmin = req.user.role === 'admin';

    if (!isAdmin && !isConnected && !isFollower && !isFollowing) {
      return res.status(403).json({ message: 'You can only chat with your connections or followers' });
    }

    const conversationId = Message.generateConversationId(req.user.id, receiver);

    const message = new Message({
      sender: req.user.id,
      receiver,
      content,
      messageType,
      attachments,
      location,
      sharedContact,
      linkPreview,
      replyTo,
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
      expiresAt,
      conversationId,
      scheduledFor: scheduledFor ? new Date(scheduledFor) : undefined,
      isScheduled: !!scheduledFor
    });

    await message.save();
    await message.populate('sender', 'name photo role');
    await message.populate('receiver', 'name photo role');

    const io = req.app.get('io');
    const msgJson = message.toJSON();
    if (io) {
      io.to(String(req.user.id)).emit('message:sent', { message: msgJson, clientTempId: idempotencyKey, timestamp: new Date() });
      io.to(String(receiver)).emit('message:received', { message: msgJson, timestamp: new Date() });
    }

    await Notification.createNotification({
      recipient: receiver,
      sender: req.user.id,
      type: 'message-received',
      title: '💬 New Message',
      content: content ? `${req.user.name}: ${content.length > 50 ? content.substring(0, 50) + '...' : content}` : `${req.user.name} sent you an attachment`,
      actionUrl: `/chat?startChat=${encodeURIComponent(req.user.email)}`,
      priority: 'normal',
      relatedData: {
        messageId: message._id,
        conversationId,
        senderId: req.user.id
      }
    });

    res.status(201).json({ message });
  } catch (error) {
    console.error('Error sending message:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get recent conversations with merged preferences & groups
// @route   GET /api/messages/conversations
// @access  Private
router.get('/conversations', protect, async (req, res) => {
  try {
    const [conversationsRaw, prefs] = await Promise.all([
      Message.findRecentConversations(req.user.id),
      ConversationPreference.find({ user: req.user.id }).lean()
    ]);

    const prefMap = new Map(prefs.map(p => [p.conversationId, p]));

    const otherUserIds = [];
    const otherIdSet = new Set();
    const groupIds = [];
    const groupIdSet = new Set();

    for (const conv of conversationsRaw) {
      const msg = conv.lastMessage;
      if (!msg) continue;
      if (msg.groupId) {
        const gId = String(msg.groupId);
        if (!groupIdSet.has(gId)) {
          groupIdSet.add(gId);
          groupIds.push(msg.groupId);
        }
      } else {
        const otherId = msg.sender.toString() === req.user.id ? msg.receiver : msg.sender;
        if (otherId) {
          const oIdStr = String(otherId);
          if (!otherIdSet.has(oIdStr)) {
            otherIdSet.add(oIdStr);
            otherUserIds.push(otherId);
          }
        }
      }
    }

    const [otherUsersList, populatedGroupsList] = await Promise.all([
      otherUserIds.length > 0
        ? User.find({ _id: { $in: otherUserIds } }).select('name email photo role isOnline status lastSeen blockedUsers').lean()
        : Promise.resolve([]),
      groupIds.length > 0
        ? populateGroup(
            ChatGroup.find({ _id: { $in: groupIds } }).select('name description avatar members admin admins inviteCode announcementMode pinnedMessages')
          )
        : Promise.resolve([])
    ]);

    const otherUserMap = new Map(otherUsersList.map(u => [String(u._id), u]));
    const groupMap = new Map(populatedGroupsList.map(g => [String(g._id), g]));
    const currentUser = req.user;
    const safeCurrentUser = currentUser ? {
      _id: currentUser._id,
      name: currentUser.name,
      email: currentUser.email,
      photo: currentUser.photo,
      role: currentUser.role,
      isOnline: currentUser.isOnline,
      status: currentUser.status
    } : null;

    const chats = await Promise.all(conversationsRaw.map(async (conv) => {
      const msg = conv.lastMessage;
      if (msg && msg.content) {
        msg.content = Message.decryptMessage(msg.content);
      }

      const pref = prefMap.get(conv._id);
      const prefMeta = {
        isMuted: Boolean(pref?.isMuted),
        isArchived: Boolean(pref?.isArchived),
        isPinned: Boolean(pref?.isPinned),
        pinnedAt: pref?.pinnedAt || null,
        disappearingSeconds: pref?.disappearingSeconds || 0,
        draftText: pref?.draftText || ''
      };

      if (msg.groupId) {
        const group = groupMap.get(String(msg.groupId));
        if (!group) return null;
        if (!group.isGroupMember(req.user.id)) return null;

        return {
          _id: `group_${group._id}`,
          isGroup: true,
          group,
          participants: [],
          lastMessage: msg,
          unreadCount: conv.unreadCount,
          ...prefMeta
        };
      }

      const otherId = msg.sender.toString() === req.user.id ? msg.receiver : msg.sender;
      if (!otherId) return null;
      const otherUser = otherUserMap.get(String(otherId)) || null;
      const { blockedByViewer, blockedByTarget } = await getBlockRelationship(currentUser, otherUser);

      const safeOtherUser = otherUser ? {
        _id: otherUser._id,
        name: otherUser.name,
        email: otherUser.email,
        photo: otherUser.photo,
        role: otherUser.role,
        isOnline: otherUser.isOnline,
        status: otherUser.status,
        lastSeen: otherUser.lastSeen
      } : null;

      return {
        _id: conv._id,
        isGroup: false,
        participants: [safeCurrentUser, safeOtherUser].filter(Boolean),
        lastMessage: msg,
        unreadCount: conv.unreadCount,
        blockedByMe: blockedByViewer,
        blockedByOther: blockedByTarget,
        ...prefMeta
      };
    }));

    const existingGroupIds = chats.filter(Boolean).filter(c => c.isGroup).map(c => c.group._id);
    const emptyGroups = await populateGroup(
      ChatGroup.find({
        $or: [{ members: req.user.id }, { admin: req.user.id }, { admins: req.user.id }],
        _id: { $nin: existingGroupIds }
      }).select('name description avatar members admin admins inviteCode announcementMode pinnedMessages')
    );

    const emptyChats = emptyGroups.map(group => {
      const convKey = `group_${group._id}`;
      const pref = prefMap.get(convKey);
      return {
        _id: convKey,
        isGroup: true,
        group,
        participants: [],
        lastMessage: null,
        unreadCount: 0,
        isMuted: Boolean(pref?.isMuted),
        isArchived: Boolean(pref?.isArchived),
        isPinned: Boolean(pref?.isPinned),
        pinnedAt: pref?.pinnedAt || null,
        disappearingSeconds: pref?.disappearingSeconds || 0,
        draftText: pref?.draftText || ''
      };
    });

    const sorted = [...chats.filter(Boolean), ...emptyChats].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      const dateA = a.lastMessage ? new Date(a.lastMessage.createdAt) : new Date(0);
      const dateB = b.lastMessage ? new Date(b.lastMessage.createdAt) : new Date(0);
      return dateB - dateA;
    });

    res.json({ chats: sorted });
  } catch (error) {
    console.error('Error fetching conversations:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get user's starred messages
// @route   GET /api/messages/starred
// @access  Private
router.get('/starred', protect, async (req, res) => {
  try {
    const messages = await Message.find({
      starredBy: req.user.id,
      'metadata.isDeleted': false,
      deletedFor: { $ne: req.user.id }
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('sender', 'name photo role')
      .populate('receiver', 'name photo role');

    res.json({ messages });
  } catch (error) {
    console.error('Error fetching starred messages:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Update per-conversation user preferences (mute, archive, pin, disappearing, draft)
// @route   PUT /api/messages/conversation/:targetId/preferences
// @access  Private
router.put('/conversation/:targetId/preferences', protect, async (req, res) => {
  try {
    const rawTarget = String(req.params.targetId);
    const conversationId = (rawTarget === 'global' || rawTarget.startsWith('group_') || rawTarget.includes('_'))
      ? rawTarget
      : Message.generateConversationId(req.user.id, rawTarget);

    const updates = {};
    if (typeof req.body.isMuted === 'boolean') updates.isMuted = req.body.isMuted;
    if (req.body.mutedUntil !== undefined) updates.mutedUntil = req.body.mutedUntil ? new Date(req.body.mutedUntil) : null;
    if (typeof req.body.isArchived === 'boolean') updates.isArchived = req.body.isArchived;
    if (typeof req.body.isPinned === 'boolean') {
      updates.isPinned = req.body.isPinned;
      updates.pinnedAt = req.body.isPinned ? new Date() : null;
    }
    if (typeof req.body.disappearingSeconds === 'number' && req.body.disappearingSeconds >= 0) {
      updates.disappearingSeconds = req.body.disappearingSeconds;
    }
    if (typeof req.body.draftText === 'string') {
      updates.draftText = req.body.draftText.slice(0, 5000);
    }

    const pref = await ConversationPreference.findOneAndUpdate(
      { user: req.user.id, conversationId },
      { $set: updates },
      { new: true, upsert: true }
    );

    res.json({ preferences: pref });
  } catch (error) {
    console.error('Error updating conversation preferences:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Mark single message as read
// @route   PUT /api/messages/:id/read
// @access  Private
router.put('/:id/read', protect, async (req, res) => {
  try {
    const message = await Message.findById(String(req.params.id));
    if (!message) {
      return res.status(404).json({ message: 'Message not found' });
    }
    if (!(await canAccessMessage(req.user.id, message))) {
      return res.status(403).json({ message: 'Not authorized to access this message' });
    }

    if (String(message.sender) === String(req.user.id)) {
      return res.json({ message: 'Sender message does not require read receipt' });
    }
    if (!message.groupId && message.receiver && String(message.receiver) !== String(req.user.id)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    await message.markAsRead(req.user.id);

    const io = req.app.get('io');
    if (io) {
      io.to(String(message.sender)).emit('message:read', {
        messageId: String(message._id),
        conversationId: message.conversationId,
        readBy: String(req.user.id),
        timestamp: new Date()
      });
    }

    res.json({ message: 'Message marked as read' });
  } catch (error) {
    console.error('Error marking message as read:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Mark all messages in conversation as read
// @route   PUT /api/messages/conversation/:userId/read
// @access  Private
router.put('/conversation/:userId/read', protect, async (req, res) => {
  try {
    const userId = String(req.params.userId);
    const conversationId = userId.startsWith('group_')
      ? userId
      : Message.generateConversationId(req.user.id, userId);

    const filter = {
      conversationId,
      sender: { $ne: req.user.id },
      'readBy.user': { $ne: req.user.id },
      'metadata.isDeleted': false
    };

    const unreadMessages = await Message.find(filter).select('_id sender');
    if (unreadMessages.length > 0) {
      const readAt = new Date();
      await Message.updateMany(
        filter,
        {
          $push: { readBy: { user: req.user.id, readAt } },
          $set: { status: 'read' }
        }
      );

      const io = req.app.get('io');
      if (io) {
        const senderIds = [...new Set(unreadMessages.map(m => String(m.sender)))];
        senderIds.forEach(sId => {
          io.to(sId).emit('messages:read:bulk', {
            conversationId,
            readBy: String(req.user.id),
            messageIds: unreadMessages.map(m => String(m._id)),
            timestamp: readAt
          });
        });
      }
    }

    res.json({ message: 'All messages marked as read', updatedCount: unreadMessages.length });
  } catch (error) {
    console.error('Error marking messages as read:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get message delivery & read receipt details
// @route   GET /api/messages/:id/info
// @access  Private
router.get('/:id/info', protect, async (req, res) => {
  try {
    const message = await Message.findById(String(req.params.id))
      .populate('deliveredTo.user', 'name photo role')
      .populate('readBy.user', 'name photo role');
    if (!message) return res.status(404).json({ message: 'Message not found' });
    if (!(await canAccessMessage(req.user.id, message))) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    res.json({
      messageId: message._id,
      status: message.status,
      sentAt: message.createdAt,
      editedAt: message.metadata?.editedAt || null,
      deliveredTo: message.deliveredTo || [],
      readBy: (message.readBy || []).filter(r => r && r.user)
    });
  } catch (error) {
    console.error('Error fetching message info:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Star / unstar message
// @route   POST /api/messages/:id/star
// @access  Private
router.post('/:id/star', protect, async (req, res) => {
  try {
    const message = await Message.findById(String(req.params.id));
    if (!message) return res.status(404).json({ message: 'Message not found' });
    if (!(await canAccessMessage(req.user.id, message))) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    const alreadyStarred = message.starredBy?.some(u => String(u) === String(req.user.id));
    if (alreadyStarred) {
      message.starredBy = message.starredBy.filter(u => String(u) !== String(req.user.id));
    } else {
      message.starredBy = [...(message.starredBy || []), req.user.id];
    }
    await message.save();

    res.json({ starred: !alreadyStarred, starredBy: message.starredBy });
  } catch (error) {
    console.error('Error starring message:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Pin / unpin message in conversation
// @route   POST /api/messages/:id/pin
// @access  Private
router.post('/:id/pin', protect, async (req, res) => {
  try {
    const message = await Message.findById(String(req.params.id));
    if (!message) return res.status(404).json({ message: 'Message not found' });
    if (!(await canAccessMessage(req.user.id, message))) {
      return res.status(403).json({ message: 'Not authorized' });
    }
    if (message.groupId) {
      const grp = await ChatGroup.findById(message.groupId).select('admin admins');
      if (grp && !grp.isGroupAdmin(req.user.id)) {
        return res.status(403).json({ message: 'Only group admins can pin group messages' });
      }
    }

    message.isPinned = !message.isPinned;
    message.pinnedAt = message.isPinned ? new Date() : null;
    message.pinnedBy = message.isPinned ? req.user.id : null;
    await message.save();

    await emitToMessageParticipants(req, message, 'message:pinned', {
      messageId: message._id,
      conversationId: message.conversationId,
      isPinned: message.isPinned
    });

    res.json({ isPinned: message.isPinned, message });
  } catch (error) {
    console.error('Error pinning message:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Edit message (time-limited 15 min)
// @route   PUT /api/messages/:id
// @access  Private (Message sender only)
router.put('/:id', protect, [
  body('content').trim().isLength({ min: 1, max: 5000 }).withMessage('Message content is required and must be under 5000 characters')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const message = await Message.findById(String(req.params.id));
    if (!message) {
      return res.status(404).json({ message: 'Message not found' });
    }
    if (!(await canAccessMessage(req.user.id, message))) {
      return res.status(403).json({ message: 'Not authorized to access this message' });
    }

    if (message.sender.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Access denied' });
    }

    if (message.isDeleted) {
      return res.status(400).json({ message: 'Cannot edit deleted message' });
    }

    if (Date.now() - new Date(message.createdAt).getTime() > EDIT_WINDOW_MS) {
      return res.status(400).json({ message: 'Messages can only be edited within 15 minutes of sending.' });
    }

    await message.editMessage(req.body.content, req.user.id);
    await message.populate('sender', 'name photo role');
    await message.populate('receiver', 'name photo role');

    const msgObj = message.toObject();
    msgObj.content = Message.decryptMessage(msgObj.content);

    await emitToMessageParticipants(req, message, 'message:edited', {
      messageId: message._id,
      content: msgObj.content,
      metadata: msgObj.metadata,
      senderId: String(message.sender?._id || message.sender),
      receiverId: message.receiver ? String(message.receiver._id || message.receiver) : null,
      groupId: message.groupId ? String(message.groupId) : null,
      isGlobal: Boolean(message.isGlobal)
    });

    res.json({ message: msgObj });
  } catch (error) {
    console.error('Error editing message:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Delete message (supports ?scope=me or ?scope=everyone)
// @route   DELETE /api/messages/:id
// @access  Private
router.delete('/:id', protect, async (req, res) => {
  try {
    const scope = req.query.scope === 'me' ? 'me' : 'everyone';
    const message = await Message.findById(String(req.params.id));
    if (!message) {
      return res.status(404).json({ message: 'Message not found' });
    }
    if (!(await canAccessMessage(req.user.id, message))) {
      return res.status(403).json({ message: 'Not authorized to access this message' });
    }

    if (scope === 'me') {
      await Message.updateOne(
        { _id: message._id },
        { $addToSet: { deletedFor: req.user.id } }
      );
      return res.json({ message: 'Message removed for you', scope: 'me' });
    }

    if (message.sender.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Access denied' });
    }

    await message.deleteMessage(req.user.id);

    await emitToMessageParticipants(req, message, 'message:unsent', {
      messageId: message._id,
      senderId: String(message.sender),
      receiverId: message.receiver ? String(message.receiver) : null,
      groupId: message.groupId ? String(message.groupId) : null,
      isGlobal: Boolean(message.isGlobal),
      deletedBy: String(req.user.id)
    });

    res.json({ message: 'Message deleted successfully', scope: 'everyone' });
  } catch (error) {
    console.error('Error deleting message:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    React to message (persists and emits live reaction update)
// @route   POST /api/messages/:id/reactions
// @access  Private
router.post('/:id/reactions', protect, [
  body('reaction').isIn(['👍', '❤️', '😊', '🎉', '👏', '🔥', '💯', '🤔', '😂', '😮', '😢', '🙏']).withMessage('Invalid reaction')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const message = await Message.findById(String(req.params.id));
    if (!message) {
      return res.status(404).json({ message: 'Message not found' });
    }
    if (!(await canAccessMessage(req.user.id, message))) {
      return res.status(403).json({ message: 'Not authorized to react to this message' });
    }

    const { reaction } = req.body;
    const existingReaction = message.reactions.find(
      r => r.user && r.user.toString() === req.user.id && r.emoji === reaction
    );

    if (existingReaction) {
      await message.removeReaction(req.user.id, reaction);
    } else {
      await message.addReaction(req.user.id, reaction);
    }
    await message.populate('reactions.user', 'name');
    await emitToMessageParticipants(req, message, 'message:reacted', {
      messageId: message._id,
      reactions: message.reactions
    });

    res.json({
      message: existingReaction ? 'Reaction removed' : 'Reaction added',
      reaction: existingReaction ? null : reaction,
      reactions: message.reactions
    });
  } catch (error) {
    console.error('Error reacting to message:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Forward message to multiple users or group IDs
// @route   POST /api/messages/:id/forward
// @access  Private
router.post('/:id/forward', protect, [
  body('receivers').isArray({ min: 1 }).withMessage('At least one receiver is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const originalMessage = await Message.findById(String(req.params.id));
    if (!originalMessage) {
      return res.status(404).json({ message: 'Message not found' });
    }
    if (!(await canAccessMessage(req.user.id, originalMessage))) {
      return res.status(403).json({ message: 'Not authorized to forward this message' });
    }

    const { receivers } = req.body;
    const forwardedMessages = [];
    const io = req.app.get('io');

    for (const rawTarget of receivers) {
      const targetStr = String(rawTarget);
      if (targetStr.startsWith('group_')) {
        const grp = await ChatGroup.findById(targetStr.replace('group_', ''));
        if (!grp || !grp.isGroupMember(req.user.id)) continue;
        if (grp.announcementMode && !grp.isGroupAdmin(req.user.id)) continue;

        const fwd = new Message({
          sender: req.user.id,
          groupId: grp._id,
          content: originalMessage.content,
          messageType: originalMessage.messageType,
          attachments: originalMessage.attachments,
          location: originalMessage.location,
          forwardedFrom: originalMessage._id,
          conversationId: targetStr
        });
        await fwd.save();
        await fwd.populate('sender', 'name photo role');
        forwardedMessages.push(fwd);
        await emitToMessageParticipants(req, fwd, 'message:received', { message: fwd.toJSON(), timestamp: new Date() });
        continue;
      }

      if (!/^[a-f\d]{24}$/i.test(targetStr)) continue;
      if (targetStr === req.user.id) continue;

      const receiverUser = await User.findById(targetStr);
      if (!receiverUser) continue;

      const { isBlocked } = await getBlockRelationship(req.user, receiverUser);
      if (isBlocked) continue;

      const conversationId = Message.generateConversationId(req.user.id, targetStr);
      const forwardedMessage = new Message({
        sender: req.user.id,
        receiver: targetStr,
        content: originalMessage.content,
        messageType: originalMessage.messageType,
        attachments: originalMessage.attachments,
        location: originalMessage.location,
        forwardedFrom: originalMessage._id,
        conversationId
      });

      await forwardedMessage.save();
      await forwardedMessage.populate('sender', 'name photo role');
      await forwardedMessage.populate('receiver', 'name photo role');
      forwardedMessages.push(forwardedMessage);

      if (io) {
        io.to(targetStr).emit('message:received', { message: forwardedMessage.toJSON(), timestamp: new Date() });
        io.to(String(req.user.id)).emit('message:sent', { message: forwardedMessage.toJSON(), timestamp: new Date() });
      }

      await Notification.createNotification({
        recipient: targetStr,
        sender: req.user.id,
        type: 'message-received',
        title: 'Forwarded Message',
        content: `${req.user.name} forwarded you a message`,
        relatedData: { messageId: forwardedMessage._id }
      });
    }

    res.json({
      message: 'Messages forwarded successfully',
      forwardedMessages: forwardedMessages.length
    });
  } catch (error) {
    console.error('Error forwarding message:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Search decrypted messages
// @route   GET /api/messages/search
// @access  Private
router.get('/search', protect, async (req, res) => {
  try {
    const { q, conversationId, startDate, endDate, page = 1, limit = 20 } = req.query;
    const skip = (Math.max(1, parseInt(page, 10) || 1) - 1) * (Math.min(50, Math.max(1, parseInt(limit, 10) || 20)));

    if (!q || !String(q).trim()) {
      return res.status(400).json({ message: 'Search query is required' });
    }

    if (conversationId && String(conversationId).startsWith('group_')) {
      const grp = await ChatGroup.findById(String(conversationId).replace('group_', '')).select('admin admins members');
      if (!grp || !grp.isGroupMember(req.user.id)) {
        return res.status(403).json({ message: 'Not authorized to search this group' });
      }
    }

    const searchResults = await Message.searchMessages(String(q), {
      userId: req.user.id,
      conversationId,
      startDate,
      endDate,
      skip,
      limit: parseInt(limit, 10) || 20
    });

    res.json(searchResults);
  } catch (error) {
    console.error('Error searching messages:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Get unread message count
// @route   GET /api/messages/unread-count
// @access  Private
router.get('/unread-count', protect, async (req, res) => {
  try {
    const unreadCount = await Message.getUnreadCount(req.user.id);
    res.json({ unreadCount });
  } catch (error) {
    console.error('Error fetching unread count:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// @desc    Delete conversation (removes history for requesting user / admin clears group)
// @route   DELETE /api/messages/conversation/:userId
// @access  Private
router.delete('/conversation/:userId', protect, async (req, res) => {
  try {
    const userId = String(req.params.userId);
    if (userId.startsWith('group_')) {
      const groupId = userId.replace('group_', '');
      const group = await ChatGroup.findById(groupId).select('admin admins');
      if (!group) {
        return res.status(404).json({ message: 'Group not found' });
      }
      if (!group.isGroupAdmin(req.user.id) && req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Only the group admin can delete this conversation' });
      }
      await Message.deleteConversation(userId, req.user.id);
      return res.json({ message: 'Conversation deleted successfully' });
    }

    await Message.deleteConversation(req.user.id, userId);
    res.json({ message: 'Conversation deleted successfully' });
  } catch (error) {
    console.error('Error deleting conversation:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
