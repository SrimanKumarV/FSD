const crypto = require('crypto');
const os = require('os');
const mongoose = require('mongoose');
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
const { setWorkspaceIo, projectRoomName } = require('../utils/workspaceRealtime');
const { getProjectAccess } = require('../services/workspacePermissionService');

const CALL_RATE_WINDOW_MS = 60 * 1000;
const MAX_CALLS_PER_MINUTE = 15;
const callAttemptLog = new Map();

function getInstanceLabel(coordRedis) {
  return process.env.RENDER_SERVICE_NAME || process.env.RENDER_EXTERNAL_URL || coordRedis?.instanceId || os.hostname();
}

async function safeFetchSockets(io, roomId, timeoutMs = 1500) {
  const localCount = io?.sockets?.adapter?.rooms?.get?.(String(roomId))?.size || 0;
  try {
    const fetchPromise = io.in(String(roomId)).fetchSockets();
    const timeoutPromise = new Promise((_, reject) => {
      const t = setTimeout(() => reject(new Error('fetchSockets_timeout')), timeoutMs);
      if (typeof t.unref === 'function') t.unref();
    });
    const list = await Promise.race([fetchPromise, timeoutPromise]);
    return { ok: true, count: list.length, localCount, sockets: list, error: null };
  } catch (err) {
    return { ok: false, count: localCount, localCount, sockets: [], error: err };
  }
}

async function resolveRecipientAvailability(io, coordRedis, receiverId) {
  const uid = String(receiverId);
  const localCount = io?.sockets?.adapter?.rooms?.get?.(uid)?.size || 0;
  if (localCount > 0) {
    return { reachable: true, method: 'local-room', localCount, remoteCount: 0, presence: null };
  }

  const [presence, fetched] = await Promise.all([
    typeof coordRedis.getUserPresence === 'function'
      ? coordRedis.getUserPresence(uid).catch(() => null)
      : (typeof coordRedis.isUserActive === 'function'
          ? coordRedis.isUserActive(uid).then(ok => (ok ? { userId: uid, status: 'online' } : null)).catch(() => null)
          : null),
    safeFetchSockets(io, uid, 1500)
  ]);

  if (fetched.ok && fetched.count > 0) {
    return { reachable: true, method: 'redis-fetch-sockets', localCount: 0, remoteCount: fetched.count, presence };
  }

  const sharedConfigured = Boolean(coordRedis?.sharedConfigured);
  const writable = typeof coordRedis?.isWritable === 'function' ? coordRedis.isWritable() : true;
  const coordinated = typeof coordRedis?.isCrossInstanceCoordinated === 'function'
    ? coordRedis.isCrossInstanceCoordinated()
    : false;

  // If shared presence shows active user and Redis adapter is write/publish healthy, deliver via adapter
  if (presence && writable && (!sharedConfigured || coordinated)) {
    return { reachable: true, method: 'shared-presence-registry', localCount: 0, remoteCount: 0, presence };
  }

  // If shared Redis is configured but write/publish is denied or disconnected, don't misreport offline
  if (sharedConfigured && (!writable || (!fetched.ok && /NOPERM|READONLY/i.test(String(fetched.error?.message || ''))))) {
    return {
      reachable: false,
      code: 'CALL_SOCKET_UNAVAILABLE',
      reason: 'socket_unavailable',
      method: 'degraded-redis-noperm',
      error: fetched.error?.message || 'Cross-instance Redis signalling unavailable'
    };
  }

  if (sharedConfigured && !fetched.ok && !presence && !coordinated) {
    return {
      reachable: false,
      code: 'CALL_PRESENCE_UNAVAILABLE',
      reason: 'presence_unavailable',
      method: 'degraded-presence',
      error: fetched.error?.message || 'Cross-instance presence check failed'
    };
  }

  return {
    reachable: false,
    code: 'CALL_RECIPIENT_OFFLINE',
    reason: 'offline',
    method: 'presence-verified-offline',
    presence: null
  };
}

function isCallRateLimited(userId) {
  const now = Date.now();
  if (callAttemptLog.size > 500) {
    for (const [k, timestamps] of callAttemptLog.entries()) {
      const alive = timestamps.filter(ts => now - ts < CALL_RATE_WINDOW_MS);
      if (alive.length === 0) callAttemptLog.delete(k);
      else callAttemptLog.set(k, alive);
    }
  }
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
  setWorkspaceIo(io);
  const instanceLabel = getInstanceLabel(coordRedis);
  const ringTimeoutMs = Math.max(
    100,
    Number(deps.ringTimeoutMs || process.env.CALL_RING_TIMEOUT_MS || 60 * 1000)
  );
  const ringTimers = new Map();

  const commRuntimeStats = {
    instance: instanceLabel,
    callAttempts: 0,
    callDelivered: 0,
    missedTimeouts: 0,
    heartbeatsReceived: 0,
    presenceEmitsQueued: 0,
    presenceEmitsFlushed: 0,
    presenceFlushes: 0,
    callFailuresByCode: {},
    recentCallEvents: []
  };

  // Batch/coalesce global presence deltas to eliminate O(N^2) reconnect/disconnect fan-out storms.
  // Preserves exact event names and payload shapes expected by SocketContext.js.
  const presenceFlushIntervalMs = Math.max(
    0,
    Number(deps.presenceFlushIntervalMs ?? process.env.PRESENCE_FLUSH_INTERVAL_MS ?? 1200)
  );
  const pendingPresenceEvents = new Map();
  let presenceFlushTimer = null;

  function flushPresenceEvents() {
    presenceFlushTimer = null;
    if (pendingPresenceEvents.size === 0) return;
    const batch = Array.from(pendingPresenceEvents.values());
    pendingPresenceEvents.clear();
    commRuntimeStats.presenceFlushes += 1;
    for (const item of batch) {
      commRuntimeStats.presenceEmitsFlushed += 1;
      io.emit(item.event, item.payload);
    }
  }

  function queuePresenceEmit(event, payload) {
    const uid = payload?.userId ? String(payload.userId).trim() : '';
    if (!uid || presenceFlushIntervalMs <= 0) {
      commRuntimeStats.presenceEmitsFlushed += 1;
      io.emit(event, payload);
      return;
    }
    if (event === 'user:online') pendingPresenceEvents.delete(`user:offline::${uid}`);
    if (event === 'user:offline') pendingPresenceEvents.delete(`user:online::${uid}`);
    pendingPresenceEvents.set(`${event}::${uid}`, { event, payload });
    commRuntimeStats.presenceEmitsQueued += 1;
    if (!presenceFlushTimer) {
      presenceFlushTimer = setTimeout(flushPresenceEvents, presenceFlushIntervalMs);
      if (typeof presenceFlushTimer.unref === 'function') presenceFlushTimer.unref();
    }
  }

  function clearRingTimer(callId) {
    if (!callId) return;
    const key = String(callId);
    const t = ringTimers.get(key);
    if (t) {
      clearTimeout(t);
      ringTimers.delete(key);
    }
  }

  function recordCallEvent(entry) {
    if (entry.code) {
      commRuntimeStats.callFailuresByCode[entry.code] = (commRuntimeStats.callFailuresByCode[entry.code] || 0) + 1;
    }
    commRuntimeStats.recentCallEvents.unshift({
      ts: new Date().toISOString(),
      instance: instanceLabel,
      ...entry
    });
    if (commRuntimeStats.recentCallEvents.length > 25) {
      commRuntimeStats.recentCallEvents.length = 25;
    }
  }

  async function restoreUserPresenceAfterCall(uid, sessionId = null) {
    if (!uid) return;
    try {
      let p = null;
      if (typeof coordRedis.restoreAvailabilityFromCall === 'function') {
        p = await coordRedis.restoreAvailabilityFromCall(uid, sessionId);
      } else if (typeof coordRedis.updateSessionAvailability === 'function') {
        p = await coordRedis.updateSessionAvailability(uid, sessionId, 'online');
      }
      const status = p?.status || p?.availability || null;
      if (status) {
        queuePresenceEmit('user:presence', {
          userId: uid,
          userName: p?.userName || null,
          status,
          availability: status,
          activeSessions: p?.activeSessions || 1,
          lastSeen: p?.lastSeen || new Date().toISOString(),
          timestamp: new Date()
        });
      }
    } catch { /* ignore presence restore error */ }
  }

  function scheduleRingTimeout(callId, callerId, calleeId, ttlMs = ringTimeoutMs) {
    clearRingTimer(callId);
    const key = String(callId);
    const timer = setTimeout(async () => {
      ringTimers.delete(key);
      try {
        if (User.db?.readyState !== 1) return;
        const expired = await CallRecord.findOneAndUpdate(
          { callId: key, status: 'ringing' },
          { $set: { status: 'missed', endedAt: new Date(), endReason: 'timeout' } },
          { new: true }
        );
        if (!expired) return;

        commRuntimeStats.missedTimeouts++;
        recordCallEvent({ callId: key, stage: 'ring_timeout', code: 'CALL_TIMEOUT', durationMs: ttlMs });
        if (callerId) {
          io.to(String(callerId)).emit('call:ended', { callId: key, reason: 'missed', code: 'CALL_TIMEOUT' });
          await restoreUserPresenceAfterCall(String(callerId));
        }
        if (calleeId) {
          io.to(String(calleeId)).emit('call:ended', { callId: key, reason: 'missed', code: 'CALL_TIMEOUT' });
          await restoreUserPresenceAfterCall(String(calleeId));
        }
      } catch (timeoutErr) {
        console.warn('[CallFlow] ring timeout cleanup skipped:', timeoutErr?.message);
      }
    }, ttlMs);
    if (typeof timer.unref === 'function') timer.unref();
    ringTimers.set(key, timer);
  }

  io._getCommunicationStats = () => ({
    ...commRuntimeStats,
    pendingPresenceEvents: pendingPresenceEvents.size,
    activeRingTimers: ringTimers.size,
    connectedLocalSockets: io?.sockets?.sockets?.size || 0
  });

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
      if (!decoded || !decoded.id || decoded.type || decoded.provider) {
        return next(new Error('Authentication error: Restricted token'));
      }

      const user = await User.findById(decoded.id).select('-password');
      if (!user) {
        return next(new Error('Authentication error: User not found'));
      }

      if (!user.isActive || user.isSuspended) {
        return next(new Error('Authentication error: User account unavailable'));
      }

      if (decoded.sv !== undefined && Number(decoded.sv) < Number(user.sessionVersion || 0)) {
        return next(new Error('Authentication error: Session revoked'));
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
    const sessionId = socket.id;

    // Join personal room and bind all listeners synchronously before any async I/O
    // so early packets immediately after 'connect' are never dropped.
    socket.join(userId);

    const setActivePresence = typeof coordRedis.setActiveSession === 'function'
      ? (uid, data) => coordRedis.setActiveSession(uid, sessionId, data)
      : (uid, data) => coordRedis.setActiveUser(uid, data);

    const removeActivePresence = typeof coordRedis.removeActiveSession === 'function'
      ? (uid) => coordRedis.removeActiveSession(uid, sessionId)
      : async (uid) => {
          await coordRedis.removeActiveUser(uid);
          return { stillOnline: false, remainingSessions: 0, presence: null, lastSeen: new Date().toISOString() };
        };

    const setSessionAvailability = typeof coordRedis.updateSessionAvailability === 'function'
      ? (uid, avail) => coordRedis.updateSessionAvailability(uid, sessionId, avail)
      : (uid, avail) => setActivePresence(uid, { userId: uid, userName, role: socket.user.role, availability: avail, lastSeen: new Date().toISOString() });

    let isDisconnected = false;

    const broadcastPresenceUpdate = async (uid, forcedStatus = null, lastSeen = new Date().toISOString()) => {
      try {
        const p = forcedStatus === 'offline'
          ? null
          : (typeof coordRedis.getUserPresence === 'function' ? await coordRedis.getUserPresence(uid) : null);
        // Never invent 'online' when presence lookup returns null
        const status = forcedStatus || p?.status || p?.availability || 'offline';
        queuePresenceEmit('user:presence', {
          userId: uid,
          userName: p?.userName || (uid === userId ? userName : null),
          status,
          availability: status,
          activeSessions: status === 'offline' ? 0 : (p?.activeSessions || 1),
          lastSeen: p?.lastSeen || lastSeen,
          timestamp: new Date()
        });
      } catch { /* ignore broadcast errors */ }
    };

    let initPresencePromise = Promise.resolve();

    const sendOnlineUsersList = async () => {
      await initPresencePromise.catch(() => {});
      const onlineUsersList = await coordRedis.getActiveUsers().catch(() => []);
      socket.emit('users:online', onlineUsersList);
    };

    socket.on('get:users:online', sendOnlineUsersList);

    socket.on('user:heartbeat', async (data) => {
      if (isDisconnected) return;
      commRuntimeStats.heartbeatsReceived++;
      const availabilityHint = data?.away === true ? 'away' : (data?.away === false ? 'online' : null);
      try {
        if (typeof coordRedis.heartbeatSession === 'function') {
          const refreshed = await coordRedis.heartbeatSession(userId, sessionId, availabilityHint);
          if (!refreshed && !isDisconnected) {
            // Re-register session if Redis restarted/evicted while the socket remained connected
            await setActivePresence(userId, {
              userId,
              userName,
              role: socket.user.role,
              availability: availabilityHint || 'online',
              lastSeen: new Date().toISOString()
            }).catch(() => {});
          }
        } else {
          await setSessionAvailability(userId, availabilityHint || 'online').catch(() => {});
        }
      } catch { /* non-fatal heartbeat failure */ }
    });

    initPresencePromise = (async () => {
      const userData = {
        userId,
        userName,
        role: socket.user.role,
        availability: 'online',
        lastSeen: new Date().toISOString()
      };

      const regRes = await setActivePresence(userId, userData).catch(() => ({ becameOnline: true, presence: userData }));

      if (regRes?.becameOnline !== false) {
        queuePresenceEmit('user:online', {
          userId,
          userName,
          status: regRes?.presence?.status || 'online',
          lastSeen: userData.lastSeen,
          timestamp: new Date()
        });
      }
      await broadcastPresenceUpdate(userId, regRes?.presence?.status || 'online', userData.lastSeen);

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

      const list = await coordRedis.getActiveUsers().catch(() => []);
      socket.emit('users:online', list);
    })();

    socket.on('user:away', async () => {
      const p = await setSessionAvailability(userId, 'away').catch(() => null);
      const aggStatus = p?.status || p?.availability || 'away';
      queuePresenceEmit('user:away', { userId, userName, status: aggStatus, lastSeen: new Date().toISOString() });
      await broadcastPresenceUpdate(userId, aggStatus);
    });

    socket.on('user:back', async () => {
      const p = await setSessionAvailability(userId, 'online').catch(() => null);
      const aggStatus = p?.status || p?.availability || 'online';
      queuePresenceEmit('user:back', { userId, userName, status: aggStatus, lastSeen: new Date().toISOString() });
      await broadcastPresenceUpdate(userId, aggStatus);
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
        if (!decoded || !decoded.id || decoded.type || decoded.provider) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Restricted token' });
          return;
        }
        if (String(decoded.id) !== userId) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Identity mismatch' });
          return;
        }
        const freshUser = await User.findById(decoded.id).select('-password');
        if (!freshUser || !freshUser.isActive || freshUser.isSuspended) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Account unavailable' });
          return;
        }
        if (decoded.sv !== undefined && Number(decoded.sv) < Number(freshUser.sessionVersion || 0)) {
          if (typeof ack === 'function') ack({ ok: false, message: 'Session revoked' });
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

        const fetchedRecv = await safeFetchSockets(io, targetStr, 800);
        const presenceOnline = typeof coordRedis.isUserActive === 'function'
          ? await coordRedis.isUserActive(targetStr).catch(() => false)
          : false;
        const isReceiverOnline = fetchedRecv.count > 0 || presenceOnline;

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
      const startedAt = Date.now();
      const reply = (res) => { if (typeof ack === 'function') ack(res); };
      const failCall = ({ callId, code, reason, message, stage }) => {
        const durationMs = Date.now() - startedAt;
        recordCallEvent({ callId, stage, code, durationMs });
        console.warn(`[CallFlow] instance=${instanceLabel} socket=${sessionId} user=${userId} callId=${callId} stage=${stage} code=${code} durationMs=${durationMs}`);
        socket.emit('call:error', { callId, code, reason, message });
        return reply({ ok: false, callId, code, reason, message });
      };

      const callId = (typeof data?.callId === 'string' && data.callId.trim()) ? data.callId.trim() : crypto.randomUUID();
      commRuntimeStats.callAttempts++;

      try {
        const receiverId = String(data?.receiverId || '').trim();
        const isVideo = Boolean(data?.isVideo);
        const callerName = data?.callerName || userName;

        // 1. Validate caller & recipient ID format
        if (!receiverId || receiverId === userId || !mongoose.Types.ObjectId.isValid(receiverId)) {
          return failCall({
            callId,
            code: 'CALL_INVALID_RECIPIENT',
            reason: 'invalid_recipient',
            message: 'Invalid call recipient',
            stage: 'validate_recipient'
          });
        }

        // 2. Rate limiting
        if (isCallRateLimited(userId)) {
          return failCall({
            callId,
            code: 'CALL_RATE_LIMITED',
            reason: 'rate_limited',
            message: 'Too many call attempts. Please wait a moment.',
            stage: 'rate_limit'
          });
        }

        // 3. Recipient existence & account status + block check
        let receiverUser;
        try {
          receiverUser = await User.findById(receiverId).select('name isActive isSuspended blockedUsers');
        } catch (dbErr) {
          console.error('[CallFlow] recipient lookup DB error:', dbErr?.message);
          return failCall({
            callId,
            code: 'CALL_DATABASE_ERROR',
            reason: 'database_error',
            message: 'Unable to verify call recipient due to database error.',
            stage: 'lookup_recipient'
          });
        }

        if (!receiverUser || !receiverUser.isActive || receiverUser.isSuspended) {
          return failCall({
            callId,
            code: 'CALL_INVALID_RECIPIENT',
            reason: 'recipient_unavailable',
            message: 'Call recipient account is unavailable.',
            stage: 'verify_recipient_status'
          });
        }

        const { isBlocked } = await getBlockRelationship(userId, receiverUser);
        if (isBlocked) {
          return failCall({
            callId,
            code: 'CALL_BLOCKED',
            reason: 'blocked',
            message: 'Unable to place call to this user',
            stage: 'block_check'
          });
        }

        // 4. Expire stale ringing records, deduplicate identical callId, and verify busy state
        let calleeBusy;
        let callerBusy;
        try {
          await CallRecord.updateMany(
            { status: 'ringing', ringExpiresAt: { $lt: new Date() } },
            { $set: { status: 'missed', endedAt: new Date(), endReason: 'timeout' } }
          );

          const duplicateCall = await CallRecord.findOne({ callId }).select('callId status');
          if (duplicateCall) {
            return reply({
              ok: duplicateCall.status === 'ringing',
              callId: duplicateCall.callId,
              status: duplicateCall.status,
              deduplicated: true
            });
          }

          [calleeBusy, callerBusy] = await Promise.all([
            CallRecord.findOne({
              status: { $in: ['ringing', 'connecting', 'connected'] },
              $or: [{ caller: receiverId }, { callee: receiverId }]
            }).select('callId'),
            CallRecord.findOne({
              status: { $in: ['ringing', 'connecting', 'connected'] },
              $or: [{ caller: userId }, { callee: userId }]
            }).select('callId')
          ]);
        } catch (dbErr) {
          console.error('[CallFlow] busy/stale call DB error:', dbErr?.message);
          return failCall({
            callId,
            code: 'CALL_DATABASE_ERROR',
            reason: 'database_error',
            message: 'Could not verify call availability.',
            stage: 'busy_check'
          });
        }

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
          }).catch(() => {});
          socket.emit('call:ended', { callId, reason: 'busy', code: 'CALL_RECIPIENT_BUSY' });
          recordCallEvent({ callId, stage: 'busy_check', code: 'CALL_RECIPIENT_BUSY', durationMs: Date.now() - startedAt });
          return reply({ ok: false, callId, code: 'CALL_RECIPIENT_BUSY', reason: 'busy', message: 'User is busy on another call' });
        }

        if (callerBusy) {
          recordCallEvent({ callId, stage: 'busy_check', code: 'CALL_CALLER_BUSY', durationMs: Date.now() - startedAt });
          return reply({ ok: false, callId, code: 'CALL_CALLER_BUSY', reason: 'busy', message: 'You already have an active call.' });
        }

        // 5. Cross-instance recipient availability resolution (safe against Redis adapter timeouts / NOPERM)
        const reachability = await resolveRecipientAvailability(io, coordRedis, receiverId);

        if (!reachability.reachable && (reachability.code === 'CALL_SOCKET_UNAVAILABLE' || reachability.code === 'CALL_PRESENCE_UNAVAILABLE')) {
          return failCall({
            callId,
            code: reachability.code,
            reason: reachability.reason,
            message: 'Real-time call routing is temporarily degraded across servers. Please try again in a moment.',
            stage: 'recipient_resolution'
          });
        }

        // 6. Create CallRecord safely
        let callRecord;
        try {
          callRecord = await CallRecord.create({
            callId,
            caller: userId,
            callee: receiverId,
            participants: [userId, receiverId],
            callType: isVideo ? 'video' : 'audio',
            status: reachability.reachable ? 'ringing' : 'missed',
            ringExpiresAt: new Date(Date.now() + ringTimeoutMs),
            ...(!reachability.reachable ? { endedAt: new Date(), endReason: 'offline' } : {})
          });
        } catch (createErr) {
          console.error('[CallFlow] CallRecord.create error:', createErr?.message);
          return failCall({
            callId,
            code: 'CALL_SESSION_CREATION_FAILED',
            reason: 'session_creation_failed',
            message: 'Could not create call session record.',
            stage: 'create_call_record'
          });
        }

        if (reachability.reachable) {
          try {
            io.to(receiverId).emit('call:incoming', {
              callId: callRecord.callId,
              callerId: userId,
              callerName,
              callerPhoto: socket.user.photo || null,
              isVideo
            });
          } catch (emitErr) {
            await CallRecord.updateOne(
              { _id: callRecord._id },
              { $set: { status: 'failed', endedAt: new Date(), endReason: 'socket_emit_failed' } }
            ).catch(() => {});
            return failCall({
              callId,
              code: 'CALL_SOCKET_UNAVAILABLE',
              reason: 'socket_unavailable',
              message: 'Failed to dispatch incoming call signal across servers.',
              stage: 'dispatch_incoming'
            });
          }

          scheduleRingTimeout(callRecord.callId, userId, receiverId, ringTimeoutMs);

          await setSessionAvailability(userId, 'in_call').catch(() => {});
          await broadcastPresenceUpdate(userId, 'in_call');

          commRuntimeStats.callDelivered++;
          const durationMs = Date.now() - startedAt;
          recordCallEvent({ callId, stage: 'ringing', code: null, method: reachability.method, durationMs });
          console.log(`[CallFlow] instance=${instanceLabel} callId=${callId} stage=ringing method=${reachability.method} durationMs=${durationMs}`);

          socket.emit('call:ringing', { callId: callRecord.callId, receiverId, resolutionMethod: reachability.method });
          return reply({ ok: true, callId: callRecord.callId, status: 'ringing', resolutionMethod: reachability.method });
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

          return failCall({
            callId: callRecord.callId,
            code: 'CALL_RECIPIENT_OFFLINE',
            reason: 'offline',
            message: 'User is offline',
            stage: 'recipient_offline'
          });
        }
      } catch (err) {
        console.error(`[CallFlow] unexpected error instance=${instanceLabel} callId=${callId}:`, err);
        return failCall({
          callId,
          code: 'CALL_DATABASE_ERROR',
          reason: 'internal_error',
          message: 'Unexpected error while initiating call.',
          stage: 'unexpected'
        });
      }
    });

    socket.on('call:answer', async (data) => {
      try {
        const callerId = String(data?.callerId || '');
        const callId = data?.callId ? String(data.callId) : null;
        if (!callerId) return;

        const session = await findAuthorizedCallSession(callId, callerId, userId);
        if (!session || String(session.callee) !== userId || session.status !== 'ringing') {
          socket.emit('call:error', { callId, code: 'CALL_INVALID_SESSION', message: 'Call session no longer valid or expired' });
          return;
        }

        const now = new Date();
        if (session.ringExpiresAt && new Date(session.ringExpiresAt).getTime() <= now.getTime()) {
          clearRingTimer(session.callId);
          const expired = await CallRecord.findOneAndUpdate(
            { _id: session._id, status: 'ringing' },
            { $set: { status: 'missed', endedAt: now, endReason: 'timeout' } },
            { new: true }
          );
          if (expired) {
            io.to(callerId).emit('call:ended', { callId: session.callId, reason: 'missed', code: 'CALL_EXPIRED' });
            await restoreUserPresenceAfterCall(callerId);
          }
          socket.emit('call:error', { callId: session.callId, code: 'CALL_EXPIRED', message: 'Incoming call has expired' });
          return;
        }

        const accepted = await CallRecord.findOneAndUpdate(
          {
            _id: session._id,
            callee: userId,
            status: 'ringing',
            $or: [
              { ringExpiresAt: { $gt: now } },
              { ringExpiresAt: { $exists: false } },
              { ringExpiresAt: null }
            ]
          },
          { $set: { status: 'connecting' } },
          { new: true }
        );
        if (!accepted) {
          socket.emit('call:error', { callId: session.callId, code: 'CALL_INVALID_SESSION', message: 'Call already answered or expired' });
          return;
        }

        clearRingTimer(accepted.callId);
        await setSessionAvailability(userId, 'in_call').catch(() => {});
        await broadcastPresenceUpdate(userId, 'in_call');

        io.to(callerId).emit('call:accepted', {
          callId: accepted.callId,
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
        const now = new Date();
        // Strictly allow connecting -> connected transition (never resurrect ended/missed/rejected calls)
        const updated = await CallRecord.findOneAndUpdate(
          {
            callId,
            status: 'connecting',
            $or: [{ caller: userId }, { callee: userId }]
          },
          {
            $set: {
              status: 'connected',
              answeredAt: now
            }
          },
          { new: true }
        );
        if (updated?.startedAt) {
          recordSetupTime(now.getTime() - new Date(updated.startedAt).getTime());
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
          clearRingTimer(session.callId);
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

          // Atomic guard ensures concurrent hangups never emit duplicate call-logs or call:ended events
          const closed = await CallRecord.findOneAndUpdate(
            {
              _id: session._id,
              status: { $in: ['ringing', 'connecting', 'connected'] }
            },
            {
              $set: {
                status: finalStatus,
                endedAt: endTime,
                durationSeconds,
                endReason: reason,
                endedBy: userId
              }
            },
            { new: true }
          );

          if (!closed) {
            return;
          }

          const mins = Math.floor(durationSeconds / 60).toString().padStart(2, '0');
          const secs = (durationSeconds % 60).toString().padStart(2, '0');
          const conversationId = Message.generateConversationId(closed.caller, closed.callee);

          // Server-authoritative persisted call-log message
          const logMsg = new Message({
            sender: closed.caller,
            receiver: closed.callee,
            conversationId,
            messageType: 'call-log',
            idempotencyKey: `calllog_${closed.callId}`,
            status: 'delivered',
            content: JSON.stringify({
              callId: closed.callId,
              type: closed.callType,
              status: finalStatus,
              duration: `${mins}:${secs}`,
              durationSeconds
            })
          });
          await logMsg.save().catch(() => {});
          await logMsg.populate('sender', 'name photo role');
          await logMsg.populate('receiver', 'name photo role');
          const logJson = logMsg.toJSON();
          io.to(String(closed.caller)).emit('message:received', { message: logJson, timestamp: endTime });
          io.to(String(closed.callee)).emit('message:received', { message: logJson, timestamp: endTime });

          io.to(targetId).emit('call:ended', {
            callId: closed.callId,
            reason
          });

          await restoreUserPresenceAfterCall(userId);
          await restoreUserPresenceAfterCall(targetId);
          return;
        }

        // If no active session exists, skip emitting duplicate call:ended for already-closed records
        if (callId) {
          clearRingTimer(callId);
          const alreadyTerminal = await CallRecord.findOne({ callId }).select('status');
          if (alreadyTerminal) {
            return;
          }
        }

        io.to(targetId).emit('call:ended', {
          callId,
          reason
        });
        await restoreUserPresenceAfterCall(userId);
        await restoreUserPresenceAfterCall(targetId);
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

    // ── Project Collaboration Workspace Rooms (RBAC-authorized) ─────────────
    socket.on('workspace:joinProject', async (data, ack) => {
      try {
        const projectId = data?.projectId ? String(data.projectId).trim() : '';
        if (!projectId) {
          if (typeof ack === 'function') ack({ ok: false, message: 'projectId is required' });
          return;
        }
        const access = await getProjectAccess(projectId, socket.user);
        if (!access.allowed) {
          if (typeof ack === 'function') ack({ ok: false, message: access.message || 'Access denied' });
          return;
        }
        const room = projectRoomName(access.project._id);
        await socket.join(room);
        if (typeof ack === 'function') ack({ ok: true, room, projectId: String(access.project._id), key: access.project.key });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, message: 'Unable to join project room' });
      }
    });

    socket.on('workspace:leaveProject', (data) => {
      const projectId = data?.projectId ? String(data.projectId).trim() : '';
      if (!projectId) return;
      socket.leave(projectRoomName(projectId));
    });

    // Handle disconnect (per-session atomic removal; never fails on fetchSockets timeouts)
    socket.on('disconnect', async () => {
      isDisconnected = true;
      const rem = await removeActivePresence(userId).catch(() => ({
        stillOnline: false,
        remainingSessions: 0,
        presence: null,
        lastSeen: new Date().toISOString()
      }));

      if (!rem.stillOnline) {
        const offlineTs = rem.lastSeen || new Date().toISOString();
        try {
          if (User.db?.readyState === 1) {
            await User.findByIdAndUpdate(userId, { lastActive: new Date() });
          }
        } catch (error) {
          console.error('Error updating last active:', error);
        }

        // Clean up any dangling active calls owned by the disconnected user after all sessions close
        try {
          if (User.db?.readyState === 1) {
            const activeCalls = await CallRecord.find({
              status: { $in: ['ringing', 'connecting', 'connected'] },
              $or: [{ caller: userId }, { callee: userId }]
            });
            for (const c of activeCalls) {
              clearRingTimer(c.callId);
              const peerId = String(c.caller) === userId ? String(c.callee) : String(c.caller);
              const updated = await CallRecord.findOneAndUpdate(
                { _id: c._id, status: { $in: ['ringing', 'connecting', 'connected'] } },
                {
                  $set: {
                    status: c.answeredAt ? 'failed' : 'missed',
                    endedAt: new Date(),
                    endReason: 'disconnect'
                  }
                },
                { new: true }
              );
              if (updated && peerId) {
                io.to(peerId).emit('call:ended', { callId: c.callId, reason: 'disconnect' });
                await restoreUserPresenceAfterCall(peerId);
              }
            }
          }
        } catch (callCleanErr) {
          console.warn('Call cleanup on disconnect skipped:', callCleanErr.message);
        }

        queuePresenceEmit('user:offline', { userId, userName, status: 'offline', lastSeen: offlineTs, timestamp: new Date() });
        await broadcastPresenceUpdate(userId, 'offline', offlineTs);
      } else {
        await broadcastPresenceUpdate(userId, rem.presence?.status || 'online');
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
