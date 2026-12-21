const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Message = require('../models/Message');
const ChatGroup = require('../models/ChatGroup');
const CallRecord = require('../models/CallRecord');
const ConversationPreference = require('../models/ConversationPreference');
const Notification = require('../models/Notification');
const { containsProfanity } = require('../utils/moderation');
const { getBlockRelationship } = require('../utils/blockHelper');
const { notificationDispatcher } = require('../services/notificationDispatcher');
const cache = require('../utils/cache');
const defaultCoordinationRedis = require('../utils/coordinationRedis');
const { recordSetupTime } = require('../routes/calls');

const CALL_RATE_WINDOW_MS = 60 * 1000;
const MAX_CALLS_PER_MINUTE = 15;
const callAttemptLog = new Map();

function isCallRateLimited(userId) {
  const now = Date.now();
  const uid = String(userId);
  const recent = (callAttemptLog.get(uid) || []).filter(ts => now - ts < CALL_RATE_WINDOW_MS);
  if (recent.length >= MAX_CALLS_PER_MINUTE) {
    callAttemptLog.set(uid, recent);
    return true;
  }
  recent.push(now);
  callAttemptLog.set(uid, recent);
  return false;
}

async function getAuthorizedGroupMemberIds(groupId, senderId) {
  const group = await ChatGroup.findById(groupId).select('admin admins members announcementMode name');
  if (!group) return { group: null, memberIds: [] };
  const memberSet = new Set([
    ...(group.admin ? [String(group.admin)] : []),
    ...(Array.isArray(group.admins) ? group.admins.map(a => String(a)) : []),
    ...(Array.isArray(group.members) ? group.members.map(m => String(m)) : [])
  ]);
  return {
    group,
    isMember: memberSet.has(String(senderId)),
    isAdmin: group.isGroupAdmin(senderId),
    memberIds: Array.from(memberSet)
  };
}

/**
 * Finds an active authorized call session where both userA and userB are participants.
 */
async function findAuthorizedCallSession(callId, userA, userB) {
  const query = {
    status: { $in: ['ringing', 'connecting', 'connected'] },
    $or: [
      { caller: userA, callee: userB },
      { caller: userB, callee: userA }
    ]
  };
  if (callId) {
    query.callId = String(callId);
  }
  return CallRecord.findOne(query).sort({ createdAt: -1 });
}

// Socket.IO handler (supports optional dependency injection for multi-instance coordination tests)
module.exports = (io, deps = {}) => {
  const coordRedis = deps.coordinationRedis || defaultCoordinationRedis;
  // Authentication middleware for Socket.IO
  io.use(async (socket, next) => {
    try {
      let token = socket.handshake.auth.token || socket.handshake.headers.authorization;

      if (!token && socket.handshake.headers.cookie) {
        const cookies = socket.handshake.headers.cookie.split(';').map(c => c.trim().split('='));
        const tokenCookie = cookies.find(c => c[0] === 'token');
        if (tokenCookie) {
          token = decodeURIComponent(tokenCookie[1]);
        }
      }

      if (!token) {
        return next(new Error('Authentication error: No token provided'));
      }

      const cleanToken = String(token).replace(/^Bearer\s+/i, '').trim();
      const decoded = jwt.verify(cleanToken, process.env.JWT_SECRET, { algorithms: ['HS256'] });

      const user = await User.findById(decoded.id).select('-password');
      if (!user) {
        return next(new Error('Authentication error: User not found'));
      }

      if (!user.isActive || user.isSuspended) {
        return next(new Error('Authentication error: User account unavailable'));
      }

      socket.user = user;
      next();
    } catch (error) {
      return next(new Error('Authentication error: Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.user._id.toString();
    const userName = socket.user.name;

    // Join personal room and bind all listeners synchronously before any async I/O
    // so early packets immediately after 'connect' are never dropped.
    socket.join(userId);

    const sendOnlineUsersList = async () => {
      const onlineUsersList = await coordRedis.getActiveUsers().catch(() => []);
      socket.emit('users:online', onlineUsersList);
    };

    socket.on('get:users:online', sendOnlineUsersList);

    (async () => {
      let isFirstConnection = false;
      try {
        const sockets = await io.in(userId).fetchSockets();
        isFirstConnection = sockets.filter(s => s.id !== socket.id).length === 0;
      } catch (e) {
        console.error('Error fetching sockets:', e);
      }

      const userData = {
        userId,
        userName,
        role: socket.user.role,
        lastSeen: new Date()
      };

      await coordRedis.setActiveUser(userId, userData);

      if (isFirstConnection) {
        io.emit('user:online', {
          userId,
          userName,
          timestamp: new Date()
        });
      }

      // Deliver any pending 'sent' messages upon reconnect
      try {
        const pendingMessages = await Message.find({
          receiver: userId,
          status: 'sent',
          'metadata.isDeleted': false
        }).select('_id sender conversationId').limit(100);

        if (pendingMessages.length > 0) {
          const msgIds = pendingMessages.map(m => m._id);
          await Message.updateMany(
            { _id: { $in: msgIds }, status: 'sent' },
            {
              $set: { status: 'delivered' },
              $push: { deliveredTo: { user: userId, deliveredAt: new Date() } }
            }
          );

          const senderMap = new Map();
          pendingMessages.forEach((m) => {
            const sId = String(m.sender);
            if (!senderMap.has(sId)) senderMap.set(sId, []);
            senderMap.get(sId).push({ messageId: String(m._id), conversationId: m.conversationId });
          });
          senderMap.forEach((items, sId) => {
            io.to(sId).emit('messages:delivered:bulk', {
              deliveredBy: userId,
              items,
              timestamp: new Date()
            });
          });
        }
      } catch (delivErr) {
        console.warn('Reconnect delivery reconciliation skipped:', delivErr.message);
      }

      await sendOnlineUsersList().catch(() => {});
    })();

    socket.on('user:away', () => {
      coordRedis.setActiveUser(userId, {
        userId,
        userName,
        role: socket.user.role,
        availability: 'away',
        lastSeen: new Date()
      }).catch(() => {});
    });

    socket.on('user:back', () => {
      coordRedis.setActiveUser(userId, {
        userId,
        userName,
        role: socket.user.role,
        availability: 'online',
        lastSeen: new Date()
      }).catch(() => {});
    });

    // Support live token refresh without disconnecting active calls or chats
    socket.on('auth:refresh', async (data, ack) => {
      try {
        const token = data?.token;
        if (!token) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Token required' });
          return;
        }
        const cleanToken = String(token).replace(/^Bearer\s+/i, '').trim();
        const decoded = jwt.verify(cleanToken, process.env.JWT_SECRET, { algorithms: ['HS256'] });
        if (String(decoded.id) !== userId) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Identity mismatch' });
          return;
        }
        const freshUser = await User.findById(decoded.id).select('-password');
        if (!freshUser || !freshUser.isActive || freshUser.isSuspended) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Account unavailable' });
          return;
        }
        socket.user = freshUser;
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, message: 'Invalid refreshed token' });
      }
    });

    // Handle private, group, and global messages with idempotency & ACK
    socket.on('message:send', async (data, ack) => {
      const sendAck = (payload) => {
        if (typeof ack === 'function') ack(payload);
      };

      try {
        const {
          receiverId,
          content,
          messageType = 'text',
          attachments = [],
          replyTo = null,
          clientTempId = null,
          location = null,
          sharedContact = null,
          expiresInSeconds = null,
          scheduledFor = null
        } = data || {};

        if (!receiverId || !content) {
          const msg = 'Receiver ID and content are required';
          socket.emit('message:error', { message: msg, clientTempId });
          return sendAck({ ok: false, message: msg, clientTempId });
        }

        // Check idempotency key to prevent duplicates on retry / multi-tab
        if (clientTempId) {
          const existing = await Message.findOne({ sender: userId, idempotencyKey: String(clientTempId) })
            .populate('sender', 'name email photo role')
            .populate('receiver', 'name email photo role')
            .populate('replyTo', 'content sender messageType metadata');
          if (existing) {
            return sendAck({ ok: true, message: existing.toJSON(), clientTempId, deduplicated: true });
          }
        }

        const isFlagged = await containsProfanity(content);
        const targetStr = String(receiverId);

        if (targetStr === 'global') {
          const message = new Message({
            sender: userId,
            content,
            messageType,
            attachments,
            location: location || undefined,
            sharedContact: sharedContact || undefined,
            replyTo: replyTo || null,
            conversationId: 'global',
            isGlobal: true,
            idempotencyKey: clientTempId ? String(clientTempId) : undefined,
            isFlagged
          });

          await message.save();
          await message.populate('sender', 'name photo role');
          if (replyTo) await message.populate('replyTo', 'content sender messageType metadata');

          const msgJson = message.toJSON();
          io.emit('message:received', { message: msgJson, timestamp: new Date() });
          io.to(userId).emit('message:sent', { message: msgJson, clientTempId, timestamp: new Date() });
          return sendAck({ ok: true, message: msgJson, clientTempId });
        }

        // Group message
        if (targetStr.startsWith('group_')) {
          const groupId = targetStr.replace('group_', '');
          const { group, isMember, isAdmin, memberIds } = await getAuthorizedGroupMemberIds(groupId, userId);

          if (!group) {
            const errMsg = 'Group not found';
            socket.emit('message:error', { message: errMsg, clientTempId });
            return sendAck({ ok: false, message: errMsg, clientTempId });
          }
          if (!isMember) {
            const errMsg = 'You are not a member of this group';
            socket.emit('message:error', { message: errMsg, clientTempId });
            return sendAck({ ok: false, message: errMsg, clientTempId });
          }
          if (group.announcementMode && !isAdmin) {
            const errMsg = 'Only group administrators can send messages in Announcement Mode';
            socket.emit('message:error', { message: errMsg, clientTempId });
            return sendAck({ ok: false, message: errMsg, clientTempId });
          }

          let expiresAt;
          if (expiresInSeconds && Number(expiresInSeconds) > 0) {
            expiresAt = new Date(Date.now() + Number(expiresInSeconds) * 1000);
          }

          const message = new Message({
            sender: userId,
            groupId,
            content,
            messageType,
            attachments,
            location: location || undefined,
            sharedContact: sharedContact || undefined,
            replyTo: replyTo || null,
            conversationId: targetStr,
            idempotencyKey: clientTempId ? String(clientTempId) : undefined,
            expiresAt,
            scheduledFor: scheduledFor ? new Date(scheduledFor) : undefined,
            isScheduled: Boolean(scheduledFor),
            isFlagged
          });

          await message.save();
          await message.populate('sender', 'name photo role');
          if (replyTo) await message.populate('replyTo', 'content sender messageType metadata');

          const messageJson = message.toJSON();

          memberIds.forEach(memberId => {
            if (memberId === userId) {
              io.to(memberId).emit('message:sent', { message: messageJson, clientTempId, timestamp: new Date() });
            } else {
              io.to(memberId).emit('message:received', { message: messageJson, timestamp: new Date() });
            }
          });

          const conversationUpdate = { conversationId: targetStr, lastMessage: messageJson, timestamp: new Date() };
          memberIds.forEach(memberId => io.to(memberId).emit('conversation:updated', conversationUpdate));
          return sendAck({ ok: true, message: messageJson, clientTempId });
        }

        // Direct 1:1 Message
        const receiver = await User.findById(targetStr);
        if (!receiver) {
          const errMsg = 'Receiver not found';
          socket.emit('message:error', { message: errMsg, clientTempId });
          return sendAck({ ok: false, message: errMsg, clientTempId });
        }

        const { blockedByViewer, blockedByTarget } = await getBlockRelationship(userId, receiver);
        if (blockedByViewer) {
          const errMsg = 'You have blocked this user. Unblock them to send messages.';
          socket.emit('message:error', { message: errMsg, clientTempId });
          return sendAck({ ok: false, message: errMsg, clientTempId });
        }
        if (blockedByTarget) {
          const errMsg = 'You cannot send messages to this user.';
          socket.emit('message:error', { message: errMsg, clientTempId });
          return sendAck({ ok: false, message: errMsg, clientTempId });
        }

        const conversationId = Message.generateConversationId(userId, targetStr);

        // Apply active disappearing messages timer if either user set one
        let resolvedDisappearing = Number(expiresInSeconds) || 0;
        if (!resolvedDisappearing) {
          const pref = await ConversationPreference.findOne({
            conversationId,
            disappearingSeconds: { $gt: 0 }
          }).select('disappearingSeconds');
          if (pref) resolvedDisappearing = pref.disappearingSeconds;
        }
        const expiresAt = resolvedDisappearing > 0
          ? new Date(Date.now() + resolvedDisappearing * 1000)
          : undefined;

        const receiverSockets = await io.in(targetStr).fetchSockets();
        const isReceiverOnline = receiverSockets.length > 0;

        const message = new Message({
          sender: userId,
          receiver: targetStr,
          content,
          messageType,
          attachments,
          location: location || undefined,
          sharedContact: sharedContact || undefined,
          replyTo: replyTo || null,
          conversationId,
          idempotencyKey: clientTempId ? String(clientTempId) : undefined,
          status: isReceiverOnline ? 'delivered' : 'sent',
          deliveredTo: isReceiverOnline ? [{ user: targetStr, deliveredAt: new Date() }] : [],
          expiresAt,
          scheduledFor: scheduledFor ? new Date(scheduledFor) : undefined,
          isScheduled: Boolean(scheduledFor),
          isFlagged
        });

        await message.save();
        await message.populate('sender', 'name email photo role');
        await message.populate('receiver', 'name email photo role');
        if (replyTo) await message.populate('replyTo', 'content sender messageType metadata');

        const msgJson = message.toJSON();

        io.to(userId).emit('message:sent', { message: msgJson, clientTempId, timestamp: new Date() });
        io.to(targetStr).emit('message:received', { message: msgJson, timestamp: new Date() });

        if (isReceiverOnline) {
          io.to(userId).emit('message:delivered', {
            messageId: String(message._id),
            conversationId,
            deliveredTo: targetStr,
            timestamp: new Date()
          });
        }

        // Respect mute preference when dispatching message notification
        const receiverPref = await ConversationPreference.findOne({ user: targetStr, conversationId }).select('isMuted mutedUntil');
        const isMuted = receiverPref?.isMuted && (!receiverPref.mutedUntil || new Date(receiverPref.mutedUntil) > new Date());

        if (!isMuted && !message.isScheduled) {
          const senderName = message.sender?.name || userName || 'Someone';
          const senderEmail = message.sender?.email;
          const chatUrl = senderEmail ? `/chat?startChat=${encodeURIComponent(senderEmail)}` : `/chat?startChat=${userId}`;
          const previewText = messageType === 'audio'
            ? `${senderName} sent a voice note`
            : messageType === 'location'
              ? `${senderName} shared a location`
              : messageType === 'contact'
                ? `${senderName} shared a contact`
                : content
                  ? `${senderName}: ${content.length > 50 ? content.substring(0, 50) + '...' : content}`
                  : `${senderName} sent an attachment`;

          await notificationDispatcher.dispatch({
            userId: targetStr,
            senderId: userId,
            type: 'message-received',
            title: '💬 New Message',
            content: previewText,
            actionUrl: chatUrl,
            relatedData: {
              messageId: message._id,
              conversationId,
              senderId: userId
            },
            priority: 'normal'
          }).catch(async () => {
            await Notification.createNotification({
              recipient: targetStr,
              sender: userId,
              type: 'message-received',
              title: '💬 New Message',
              content: previewText,
              actionUrl: chatUrl,
              relatedData: { messageId: message._id, conversationId, senderId: userId },
              priority: 'normal',
              requiresAction: false
            });
          });
        }

        const conversationUpdate = { conversationId, lastMessage: msgJson, timestamp: new Date() };
        io.to(userId).emit('conversation:updated', conversationUpdate);
        io.to(targetStr).emit('conversation:updated', conversationUpdate);

        return sendAck({ ok: true, message: msgJson, clientTempId });
      } catch (error) {
        console.error('Message send error:', error);
        socket.emit('message:error', { message: 'Failed to send message', clientTempId: data?.clientTempId });
        return sendAck({ ok: false, message: 'Failed to send message', clientTempId: data?.clientTempId });
      }
    });

    // Reaction across DMs, groups, and global chat
    socket.on('message:react', async (data) => {
      try {
        const { messageId, emoji } = data || {};
        if (!messageId || !emoji) return;

        const message = await Message.findById(messageId);
        if (!message) return;

        let targetIds = [];
        if (message.isGlobal) {
          await message.addReaction(userId, emoji);
          await message.populate('reactions.user', 'name');
          io.emit('message:reacted', { messageId: message._id, reactions: message.reactions });
          return;
        }

        if (message.groupId) {
          const { isMember, memberIds } = await getAuthorizedGroupMemberIds(message.groupId, userId);
          if (!isMember) return;
          targetIds = memberIds;
        } else if (String(message.sender) === userId || String(message.receiver) === userId) {
          targetIds = [String(message.sender), String(message.receiver)].filter(Boolean);
        } else {
          return;
        }

        await message.addReaction(userId, emoji);
        await message.populate('reactions.user', 'name');

        const reactionUpdate = { messageId: message._id, reactions: message.reactions };
        new Set(targetIds).forEach(uid => io.to(uid).emit('message:reacted', reactionUpdate));
      } catch (error) {
        console.error('Reaction error:', error);
      }
    });

    // Unsend / Delete for everyone via socket (also reachable via REST DELETE /api/messages/:id)
    socket.on('message:unsend', async (data) => {
      try {
        const { messageId } = data || {};
        if (!messageId) return;

        const message = await Message.findById(messageId);
        if (!message || String(message.sender) !== userId) return;

        await message.deleteMessage(userId);
        const unsendUpdate = {
          messageId: message._id,
          senderId: userId,
          receiverId: message.receiver ? String(message.receiver) : null,
          groupId: message.groupId ? String(message.groupId) : null,
          deletedBy: userId
        };

        if (message.isGlobal) {
          io.emit('message:unsent', unsendUpdate);
        } else if (message.groupId) {
          const { memberIds } = await getAuthorizedGroupMemberIds(message.groupId, userId);
          new Set(memberIds).forEach(uid => io.to(uid).emit('message:unsent', unsendUpdate));
        } else {
          if (message.receiver) io.to(String(message.receiver)).emit('message:unsent', unsendUpdate);
          io.to(userId).emit('message:unsent', unsendUpdate);
        }
      } catch (error) {
        console.error('Unsend error:', error);
      }
    });

    // Explicit delivery acknowledgement
    socket.on('message:delivered', async (data) => {
      try {
        const { messageId } = data || {};
        if (!messageId) return;
        const message = await Message.findById(messageId);
        if (!message) return;
        const isRecipient = String(message.receiver) === userId || Boolean(message.groupId);
        if (!isRecipient) return;
        await message.markAsDelivered(userId);
        io.to(String(message.sender)).emit('message:delivered', {
          messageId: String(message._id),
          deliveredTo: userId,
          conversationId: message.conversationId,
          timestamp: new Date()
        });
      } catch (err) {
        console.error('Delivery ack error:', err.message);
      }
    });

    // Read receipt (works for both 1:1 DMs and Group chats)
    socket.on('message:read', async (data) => {
      try {
        const { messageId } = data || {};
        if (!messageId) return;

        const message = await Message.findById(messageId);
        if (!message) return;

        if (message.groupId) {
          const { isMember } = await getAuthorizedGroupMemberIds(message.groupId, userId);
          if (!isMember) return;
        } else if (!message.receiver || String(message.receiver) !== userId) {
          return;
        }

        await message.markAsRead(userId);

        io.to(String(message.sender)).emit('message:read', {
          messageId: String(message._id),
          conversationId: message.conversationId,
          readBy: userId,
          timestamp: new Date()
        });
      } catch (error) {
        console.error('Message read error:', error);
      }
    });

    // Typing & Audio Recording indicators for DM & Groups
    const emitPresenceActivity = async (eventName, receiverId) => {
      if (!receiverId) return;
      const targetStr = String(receiverId);
      const payload = { userId, userName, conversationId: targetStr };
      if (targetStr.startsWith('group_')) {
        const { isMember, memberIds } = await getAuthorizedGroupMemberIds(targetStr.replace('group_', ''), userId);
        if (!isMember) return;
        memberIds.forEach(uid => {
          if (uid !== userId) io.to(uid).emit(eventName, payload);
        });
      } else {
        io.to(targetStr).emit(eventName, payload);
      }
    };

    socket.on('typing:start', (data) => emitPresenceActivity('typing:start', data?.receiverId));
    socket.on('typing:stop', (data) => emitPresenceActivity('typing:stop', data?.receiverId));
    socket.on('recording:start', (data) => emitPresenceActivity('recording:start', data?.receiverId));
    socket.on('recording:stop', (data) => emitPresenceActivity('recording:stop', data?.receiverId));

    // Room join / leave (authorized)
    socket.on('room:join', async (data) => {
      try {
        const roomId = typeof data?.roomId === 'string' ? data.roomId.trim() : '';
        if (!roomId) return;

        if (/^[a-f\d]{24}$/i.test(roomId) && roomId !== userId) {
          socket.emit('room:error', { message: 'Not authorized to join private user room' });
          return;
        }
        if (roomId.startsWith('group_')) {
          const { isMember } = await getAuthorizedGroupMemberIds(roomId.replace('group_', ''), userId);
          if (!isMember) {
            socket.emit('room:error', { message: 'Not authorized to join this group room' });
            return;
          }
        } else if (roomId !== userId && roomId !== 'global') {
          socket.emit('room:error', { message: 'Invalid or unauthorized room' });
          return;
        }

        socket.join(roomId);
        socket.emit('room:joined', { roomId, timestamp: new Date() });
      } catch (err) {
        console.error('Room join error:', err);
      }
    });

    socket.on('room:leave', (data) => {
      if (data?.roomId) {
        socket.leave(data.roomId);
        socket.emit('room:left', { roomId: data.roomId, timestamp: new Date() });
      }
    });

    // --- SERVER-AUTHORITATIVE WEBRTC CALL SIGNALLING ---

    socket.on('call:request', async (data, ack) => {
      const reply = (res) => { if (typeof ack === 'function') ack(res); };
      try {
        const receiverId = String(data?.receiverId || '');
        const isVideo = Boolean(data?.isVideo);
        const callId = (typeof data?.callId === 'string' && data.callId.trim()) ? data.callId.trim() : crypto.randomUUID();
        const callerName = data?.callerName || userName;

        if (!receiverId || receiverId === userId) {
          socket.emit('call:error', { callId, message: 'Invalid call recipient' });
          return reply({ ok: false, message: 'Invalid call recipient' });
        }

        if (isCallRateLimited(userId)) {
          socket.emit('call:error', { callId, message: 'Too many call attempts. Please wait a moment.' });
          return reply({ ok: false, message: 'Rate limited' });
        }

        const { isBlocked } = await getBlockRelationship(userId, receiverId);
        if (isBlocked) {
          socket.emit('call:error', { callId, message: 'Unable to place call to this user' });
          return reply({ ok: false, message: 'Blocked' });
        }

        // Expire stale ringing records older than 60s
        await CallRecord.updateMany(
          { status: 'ringing', ringExpiresAt: { $lt: new Date() } },
          { $set: { status: 'missed', endedAt: new Date(), endReason: 'timeout' } }
        );

        // Busy check: is callee currently in an active non-expired call?
        const calleeBusy = await CallRecord.findOne({
          status: { $in: ['ringing', 'connecting', 'connected'] },
          $or: [{ caller: receiverId }, { callee: receiverId }]
        }).select('callId');

        if (calleeBusy) {
          await CallRecord.create({
            callId,
            caller: userId,
            callee: receiverId,
            participants: [userId, receiverId],
            callType: isVideo ? 'video' : 'audio',
            status: 'busy',
            endedAt: new Date(),
            endReason: 'busy'
          });
          socket.emit('call:ended', { callId, reason: 'busy' });
          return reply({ ok: false, callId, reason: 'busy', message: 'User is busy on another call' });
        }

        const sockets = await io.in(receiverId).fetchSockets();
        const callRecord = await CallRecord.create({
          callId,
          caller: userId,
          callee: receiverId,
          participants: [userId, receiverId],
          callType: isVideo ? 'video' : 'audio',
          status: sockets.length > 0 ? 'ringing' : 'missed',
          ringExpiresAt: new Date(Date.now() + 60 * 1000),
          ...(sockets.length === 0 ? { endedAt: new Date(), endReason: 'offline' } : {})
        });

        if (sockets.length > 0) {
          io.to(receiverId).emit('call:incoming', {
            callId: callRecord.callId,
            callerId: userId,
            callerName,
            callerPhoto: socket.user.photo || null,
            isVideo
          });
          socket.emit('call:ringing', { callId: callRecord.callId, receiverId });
          return reply({ ok: true, callId: callRecord.callId, status: 'ringing' });
        } else {
          // Persist missed call notification / wake push for offline recipient
          await notificationDispatcher.dispatch({
            userId: receiverId,
            senderId: userId,
            type: 'system-announcement',
            title: isVideo ? '📹 Missed Video Call' : '📞 Missed Voice Call',
            content: `${callerName} tried to ${isVideo ? 'video' : 'voice'} call you`,
            actionUrl: `/chat`,
            relatedData: { callId: callRecord.callId, callerId: userId },
            priority: 'high'
          }).catch(() => {});

          socket.emit('call:error', { callId: callRecord.callId, message: 'User is offline' });
          return reply({ ok: false, callId: callRecord.callId, reason: 'offline', message: 'User is offline' });
        }
      } catch (err) {
        console.error('call:request error:', err);
        socket.emit('call:error', { message: 'Failed to initiate call' });
        return reply({ ok: false, message: 'Failed to initiate call' });
      }
    });

    socket.on('call:answer', async (data) => {
      try {
        const callerId = String(data?.callerId || '');
        const callId = data?.callId ? String(data.callId) : null;
        if (!callerId) return;

        const session = await findAuthorizedCallSession(callId, callerId, userId);
        if (!session || String(session.callee) !== userId || session.status !== 'ringing') {
          socket.emit('call:error', { callId, message: 'Call session no longer valid or expired' });
          return;
        }

        session.status = 'connecting';
        await session.save();

        io.to(callerId).emit('call:accepted', {
          callId: session.callId,
          calleeId: userId,
          answer: data?.answer
        });
      } catch (err) {
        console.error('call:answer error:', err);
      }
    });

    // Triggered by peer when WebRTC ICE/DTLS state reaches connected
    socket.on('call:connected', async (data) => {
      try {
        const callId = data?.callId ? String(data.callId) : null;
        if (!callId) return;
        const session = await CallRecord.findOne({ callId });
        if (!session) return;
        if (String(session.caller) !== userId && String(session.callee) !== userId) return;
        if (session.status !== 'connected') {
          session.status = 'connected';
          session.answeredAt = session.answeredAt || new Date();
          await session.save();
          if (session.startedAt) {
            recordSetupTime(session.answeredAt.getTime() - new Date(session.startedAt).getTime());
          }
        }
      } catch (err) {
        console.error('call:connected error:', err);
      }
    });

    // Authorize signalling strictly against active CallRecord (prevents arbitrary relay spoofing)
    socket.on('call:signal', async (data) => {
      try {
        const targetId = String(data?.targetId || '');
        const callId = data?.callId ? String(data.callId) : null;
        if (!targetId || !data?.signal) return;

        const session = await findAuthorizedCallSession(callId, userId, targetId);
        if (!session) {
          socket.emit('call:error', { callId, message: 'Unauthorized or expired call signalling session' });
          return;
        }

        io.to(targetId).emit('call:signal', {
          callId: session.callId,
          fromUserId: userId,
          signal: data.signal
        });
      } catch (err) {
        console.error('call:signal error:', err);
      }
    });

    socket.on('call:end', async (data) => {
      try {
        const targetId = String(data?.targetId || '');
        const callId = data?.callId ? String(data.callId) : null;
        const reason = String(data?.reason || 'ended');
        if (!targetId) return;

        const session = await findAuthorizedCallSession(callId, userId, targetId);
        if (session) {
          const endTime = new Date();
          let durationSeconds = 0;
          if (session.answeredAt) {
            durationSeconds = Math.max(0, Math.round((endTime.getTime() - new Date(session.answeredAt).getTime()) / 1000));
          }

          let finalStatus = 'ended';
          if (reason === 'rejected') finalStatus = 'rejected';
          else if (reason === 'missed' || (session.status === 'ringing' && !session.answeredAt && String(session.caller) === userId)) finalStatus = 'missed';
          else if (reason === 'busy') finalStatus = 'busy';
          else if (reason === 'network_error' || reason === 'failed') finalStatus = 'failed';

          session.status = finalStatus;
          session.endedAt = endTime;
          session.durationSeconds = durationSeconds;
          session.endReason = reason;
          session.endedBy = userId;
          await session.save();

          const mins = Math.floor(durationSeconds / 60).toString().padStart(2, '0');
          const secs = (durationSeconds % 60).toString().padStart(2, '0');
          const conversationId = Message.generateConversationId(session.caller, session.callee);

          // Server-authoritative persisted call-log message
          const logMsg = new Message({
            sender: session.caller,
            receiver: session.callee,
            conversationId,
            messageType: 'call-log',
            idempotencyKey: `calllog_${session.callId}`,
            status: 'delivered',
            content: JSON.stringify({
              callId: session.callId,
              type: session.callType,
              status: finalStatus,
              duration: `${mins}:${secs}`,
              durationSeconds
            })
          });
          await logMsg.save().catch(() => {});
          await logMsg.populate('sender', 'name photo role');
          await logMsg.populate('receiver', 'name photo role');
          const logJson = logMsg.toJSON();
          io.to(String(session.caller)).emit('message:received', { message: logJson, timestamp: endTime });
          io.to(String(session.callee)).emit('message:received', { message: logJson, timestamp: endTime });
        }

        io.to(targetId).emit('call:ended', {
          callId: session?.callId || callId,
          reason
        });
      } catch (err) {
        console.error('call:end error:', err);
      }
    });

    socket.on('group:call:decline', async (data) => {
      try {
        const groupId = String(data?.groupId || '').replace(/^group_/, '').trim();
        const callId = data?.callId ? String(data.callId).trim() : null;
        if (!groupId || !callId) return;
        const { isMember, memberIds } = await getAuthorizedGroupMemberIds(groupId, userId);
        if (!isMember) return;
        memberIds.forEach((uid) => {
          if (uid !== userId) {
            io.to(uid).emit('group:call:declined', {
              groupId,
              callId,
              userId,
              userName
            });
          }
        });
      } catch (err) {
        console.error('group:call:decline error:', err);
      }
    });

    // Handle disconnect
    socket.on('disconnect', async () => {
      const sockets = await io.in(userId).fetchSockets();
      if (sockets.length === 0) {
        await coordRedis.removeActiveUser(userId);

        try {
          await User.findByIdAndUpdate(userId, { lastActive: new Date() });
        } catch (error) {
          console.error('Error updating last active:', error);
        }

        // Clean up any dangling active calls owned by the disconnected user after all tabs close
        try {
          if (User.db?.readyState === 1) {
            const activeCalls = await CallRecord.find({
              status: { $in: ['ringing', 'connecting', 'connected'] },
              $or: [{ caller: userId }, { callee: userId }]
            });
            for (const c of activeCalls) {
              const peerId = String(c.caller) === userId ? String(c.callee) : String(c.caller);
              c.status = c.answeredAt ? 'failed' : 'missed';
              c.endedAt = new Date();
              c.endReason = 'disconnect';
              await c.save();
              if (peerId) {
                io.to(peerId).emit('call:ended', { callId: c.callId, reason: 'disconnect' });
              }
            }
          }
        } catch (callCleanErr) {
          console.warn('Call cleanup on disconnect skipped:', callCleanErr.message);
        }

        io.emit('user:offline', { userId, userName, timestamp: new Date() });

        const onlineUsersList = await coordRedis.getActiveUsers().catch(() => []);
        io.emit('users:online', onlineUsersList);
      }
    });

    socket.on('error', (error) => {
      console.error('Socket error:', error);
      socket.emit('error', { message: 'An error occurred' });
    });
  });

  return {
    sendNotification: async (userId, notificationData) => {
      io.to(userId).emit('notification:received', notificationData);
    },
    sendNotificationToUsers: async (userIds, notificationData) => {
      userIds.forEach(userId => {
        io.to(userId).emit('notification:received', notificationData);
      });
    },
    sendSystemMessage: (message) => {
      io.emit('system:message', { message, timestamp: new Date() });
    },
    getOnlineUsersCount: async () => coordRedis.getActiveUsersCount(),
    getOnlineUsers: async () => coordRedis.getActiveUsers(),
    isUserOnline: async (userId) => coordRedis.isUserActive(userId)
  };
};
