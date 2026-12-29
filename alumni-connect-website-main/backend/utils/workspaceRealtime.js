/**
 * Centralized Socket.IO emitter, mention resolver, and deduplicated notification
 * helper for Alumnex Connect's Project Collaboration workspace.
 *
 * Uses the server's single Socket.IO instance (with @socket.io/redis-adapter)
 * so room emits automatically fan out across all three Render backend instances.
 */

const crypto = require('crypto');
const WorkspaceMember = require('../models/WorkspaceMember');
const cache = require('./cache');

let ioRef = null;

function setWorkspaceIo(io) {
  ioRef = io;
}

function getWorkspaceIo() {
  return ioRef;
}

function projectRoomName(projectId) {
  return `workspace:project:${String(projectId)}`;
}

function emitWorkspaceEvent(projectId, eventName, payload = {}) {
  if (!ioRef || !projectId || !eventName) return false;
  const eventId = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  ioRef.to(projectRoomName(projectId)).emit(eventName, {
    ...payload,
    projectId: String(projectId),
    eventId,
    timestamp: new Date().toISOString()
  });
  return true;
}

function emitWorkspaceUserEvent(userId, eventName, payload = {}) {
  if (!ioRef || !userId || !eventName) return false;
  const eventId = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  ioRef.to(String(userId)).emit(eventName, {
    ...payload,
    eventId,
    timestamp: new Date().toISOString()
  });
  return true;
}

/**
 * Extracts normalized @mention tokens from comment/description text (capped at 15).
 * Supports @alice, @alice.smith, @alice@example.com, or @"Alice Owner".
 */
function extractMentionTokens(text) {
  if (typeof text !== 'string' || !text.includes('@')) return [];
  const tokens = new Set();
  const quotedRe = /@"([^"]{2,60})"/g;
  let m;
  while ((m = quotedRe.exec(text)) !== null) {
    tokens.add(m[1].trim().toLowerCase());
    if (tokens.size >= 15) return Array.from(tokens);
  }
  const wordRe = /(?:^|[\s,(])@([a-zA-Z0-9._-]{2,60})/g;
  while ((m = wordRe.exec(text)) !== null) {
    tokens.add(m[1].trim().toLowerCase());
    if (tokens.size >= 15) break;
  }
  return Array.from(tokens);
}

/**
 * Resolves @mentions strictly against active members of the target project
 * (never leaks outsiders and caps recipients at 10 per comment).
 */
async function resolveMentionedMembers(text, projectId, actorId = null) {
  const tokens = extractMentionTokens(text);
  if (tokens.length === 0 || !projectId) return [];

  const members = await WorkspaceMember.find({ project: projectId })
    .populate('user', 'name email isActive')
    .limit(100)
    .lean();

  const matched = [];
  const seen = new Set();
  const actorStr = actorId ? String(actorId) : null;

  for (const mem of members) {
    const u = mem.user;
    if (!u || u.isActive === false) continue;
    const uid = String(u._id);
    if (uid === actorStr || seen.has(uid)) continue;

    const fullName = String(u.name || '').trim().toLowerCase();
    const firstName = fullName.split(/\s+/)[0] || '';
    const underscored = fullName.replace(/\s+/g, '_');
    const dotted = fullName.replace(/\s+/g, '.');
    const email = String(u.email || '').trim().toLowerCase();
    const emailLocal = email.split('@')[0] || '';

    const hit = tokens.some(tok =>
      tok === fullName ||
      (firstName.length >= 2 && tok === firstName) ||
      tok === underscored ||
      tok === dotted ||
      tok === email ||
      (emailLocal.length >= 2 && tok === emailLocal)
    );

    if (hit) {
      seen.add(uid);
      matched.push({ _id: u._id, name: u.name, email: u.email });
      if (matched.length >= 10) break;
    }
  }

  return matched;
}

/**
 * Deduplicates notifications using Redis/cache SET NX (30s window) and delegates
 * delivery to Alumnex Connect's existing notificationDispatcher.
 */
async function safeDispatchWorkspaceNotification({
  recipientIds = [],
  senderUser = null,
  dedupeKey = '',
  title = '',
  content = '',
  metadata = {}
}) {
  if (!Array.isArray(recipientIds) || recipientIds.length === 0) return { dispatched: 0 };
  if (process.env.NODE_ENV === 'test') return { dispatched: 0, skippedTest: true };

  const senderId = senderUser ? String(senderUser._id || senderUser.id || '') : null;
  const uniqueTargets = Array.from(new Set(recipientIds.map(String).filter(id => id && id !== senderId))).slice(0, 15);
  if (uniqueTargets.length === 0) return { dispatched: 0 };

  let dispatcher = null;
  try {
    const mod = require('../services/notificationDispatcher');
    dispatcher = mod.notificationDispatcher || (typeof mod.dispatch === 'function' ? mod : null);
  } catch {
    return { dispatched: 0 };
  }
  if (!dispatcher || typeof dispatcher.dispatch !== 'function') return { dispatched: 0 };

  let dispatched = 0;
  for (const rid of uniqueTargets) {
    if (dedupeKey) {
      try {
        const isFirst = await cache.setNX(`ws:notif:${dedupeKey}:${rid}`, '1', 30);
        if (!isFirst) continue;
      } catch {
        // Proceed if cache temporarily unavailable
      }
    }
    try {
      await dispatcher.dispatch({
        recipientId: rid,
        senderId,
        type: 'PROJECT_UPDATE',
        title: String(title || 'Project update').slice(0, 100),
        content: String(content || '').slice(0, 500),
        metadata
      });
      dispatched++;
    } catch {
      // Non-fatal
    }
  }
  return { dispatched };
}

module.exports = {
  setWorkspaceIo,
  getWorkspaceIo,
  projectRoomName,
  emitWorkspaceEvent,
  emitWorkspaceUserEvent,
  extractMentionTokens,
  resolveMentionedMembers,
  safeDispatchWorkspaceNotification
};
