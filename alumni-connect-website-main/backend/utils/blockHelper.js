const User = require('../models/User');

function hasId(list, targetId) {
  if (!Array.isArray(list) || !targetId) return false;
  const targetStr = targetId.toString();
  return list.some((id) => id && id.toString() === targetStr);
}

async function safeSelectById(id, fields) {
  const query = User.findById(id);
  if (!query) return null;
  const selected = typeof query.select === 'function' ? query.select(fields) : query;
  if (selected && typeof selected.lean === 'function') {
    return selected.lean();
  }
  return selected;
}

async function safeFind(filter, fields) {
  const query = User.find(filter);
  if (!query) return [];
  const selected = typeof query.select === 'function' ? query.select(fields) : query;
  if (selected && typeof selected.lean === 'function') {
    return selected.lean();
  }
  return selected;
}

/**
 * Checks directional and mutual block status between viewer and target user.
 * Accepts either user IDs or preloaded user documents.
 */
async function getBlockRelationship(viewerOrId, targetOrId) {
  if (!viewerOrId || !targetOrId) {
    return { blockedByViewer: false, blockedByTarget: false, isBlocked: false };
  }

  const viewerId = (viewerOrId._id || viewerOrId.id || viewerOrId).toString();
  const targetId = (targetOrId._id || targetOrId.id || targetOrId).toString();

  if (viewerId === targetId) {
    return { blockedByViewer: false, blockedByTarget: false, isBlocked: false };
  }

  const [viewerDoc, targetDoc] = await Promise.all([
    Array.isArray(viewerOrId.blockedUsers)
      ? viewerOrId
      : safeSelectById(viewerId, 'blockedUsers'),
    Array.isArray(targetOrId.blockedUsers)
      ? targetOrId
      : safeSelectById(targetId, 'blockedUsers'),
  ]);

  const blockedByViewer = hasId(viewerDoc?.blockedUsers, targetId);
  const blockedByTarget = hasId(targetDoc?.blockedUsers, viewerId);

  return {
    blockedByViewer,
    blockedByTarget,
    isBlocked: blockedByViewer || blockedByTarget,
  };
}

/**
 * Returns unique string IDs of all users mutually blocked with viewerId
 * (users blocked by viewer + users who blocked viewer).
 */
async function getMutuallyBlockedUserIds(viewerOrId) {
  if (!viewerOrId) return [];
  const viewerId = (viewerOrId._id || viewerOrId.id || viewerOrId).toString();

  const [viewerDoc, blockers] = await Promise.all([
    Array.isArray(viewerOrId.blockedUsers)
      ? viewerOrId
      : safeSelectById(viewerId, 'blockedUsers'),
    safeFind({ blockedUsers: viewerId }, '_id'),
  ]);

  const ids = new Set();
  (viewerDoc?.blockedUsers || []).forEach((id) => id && ids.add(id.toString()));
  (blockers || []).forEach((u) => u?._id && ids.add(u._id.toString()));
  return Array.from(ids);
}

module.exports = {
  hasId,
  getBlockRelationship,
  getMutuallyBlockedUserIds,
};
