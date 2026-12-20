const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const router = express.Router();
const { protect } = require('../middleware/auth');
const CallRecord = require('../models/CallRecord');
const ChatGroup = require('../models/ChatGroup');
const cache = require('../utils/cache');

const DEFAULT_STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

/**
 * Generates short-lived Coturn REST API HMAC-SHA1 credentials
 * (`use-auth-secret` specification) or fetches ephemeral Managed TURN credentials server-side.
 * Permanent TURN secrets are NEVER sent directly to clients.
 */
async function buildEphemeralIceServers(userId) {
  const iceServers = [...DEFAULT_STUN_SERVERS];
  let turnConfigured = false;
  let turnProvider = 'stun-only';

  // Option A: Coturn REST shared-secret HMAC-SHA1 ephemeral credentials
  const sharedSecret = process.env.TURN_SHARED_SECRET && process.env.TURN_SHARED_SECRET.trim();
  const rawTurnUrls = process.env.TURN_URLS && process.env.TURN_URLS.trim();
  if (sharedSecret && rawTurnUrls) {
    const ttlSeconds = Math.min(86400, Math.max(300, Number(process.env.TURN_TTL_SECONDS) || 3600));
    const unixExpiry = Math.floor(Date.now() / 1000) + ttlSeconds;
    const username = `${unixExpiry}:${String(userId)}`;
    const credential = crypto.createHmac('sha1', sharedSecret).update(username).digest('base64');

    const urls = rawTurnUrls.split(',').map(u => u.trim()).filter(Boolean);
    if (urls.length > 0) {
      iceServers.push({ urls, username, credential });
      turnConfigured = true;
      turnProvider = 'coturn-hmac-ephemeral';
    }
  }

  // Option B: Metered Managed TURN dynamic ephemeral API (cached per user for 30m)
  const meteredDomain = process.env.METERED_DOMAIN && process.env.METERED_DOMAIN.trim();
  const meteredApiKey = process.env.METERED_API_KEY && process.env.METERED_API_KEY.trim();
  if (!turnConfigured && meteredDomain && meteredApiKey) {
    const cacheKey = 'turn:metered:ephemeral';
    let cachedTurn = await cache.get(cacheKey);
    if (!cachedTurn) {
      try {
        const cleanDomain = meteredDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
        const resp = await axios.get(
          `https://${cleanDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`,
          { timeout: 5000 }
        );
        if (Array.isArray(resp.data)) {
          cachedTurn = resp.data;
          await cache.set(cacheKey, cachedTurn, 1800);
        }
      } catch (err) {
        console.warn('[Calls/TURN] Metered ephemeral credential fetch failed:', err.message);
      }
    }
    if (Array.isArray(cachedTurn) && cachedTurn.length > 0) {
      // Append only relay entries (avoid duplicating default STUN unless needed)
      cachedTurn.forEach(entry => {
        if (entry && entry.urls) iceServers.push(entry);
      });
      turnConfigured = true;
      turnProvider = 'metered-ephemeral-api';
    }
  }

  // Option C: Self-hosted/external TURN with server-minted runtime proxy config
  const serverTurnUrl = process.env.TURN_URL && process.env.TURN_URL.trim();
  const serverTurnUser = process.env.TURN_USERNAME && process.env.TURN_USERNAME.trim();
  const serverTurnCred = process.env.TURN_CREDENTIAL && process.env.TURN_CREDENTIAL.trim();
  if (!turnConfigured && serverTurnUrl && serverTurnUser && serverTurnCred) {
    iceServers.push({
      urls: serverTurnUrl.split(',').map(u => u.trim()).filter(Boolean),
      username: serverTurnUser,
      credential: serverTurnCred
    });
    turnConfigured = true;
    turnProvider = 'server-managed-turn';
  }

  return {
    iceServers,
    turnConfigured,
    turnProvider,
    ttlSeconds: turnConfigured ? 3600 : null,
    expiresAt: turnConfigured ? new Date(Date.now() + 3600 * 1000).toISOString() : null
  };
}

// @desc    Get time-limited WebRTC ICE/TURN server configuration
// @route   GET /api/calls/ice-config
// @access  Private
router.get('/ice-config', protect, async (req, res) => {
  try {
    const config = await buildEphemeralIceServers(req.user.id);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      success: true,
      ...config
    });
  } catch (error) {
    console.error('Error building ICE config:', error);
    res.status(500).json({ message: 'Failed to load call network configuration' });
  }
});

// @desc    Get user's persisted call history
// @route   GET /api/calls/history
// @access  Private
router.get('/history', protect, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const skip = (page - 1) * limit;

    const query = {
      $or: [
        { caller: req.user.id },
        { callee: req.user.id },
        { participants: req.user.id }
      ]
    };

    const [calls, total, missedCount] = await Promise.all([
      CallRecord.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('caller', 'name photo email role')
        .populate('callee', 'name photo email role')
        .populate('groupId', 'name avatar'),
      CallRecord.countDocuments(query),
      CallRecord.countDocuments({
        callee: req.user.id,
        status: 'missed'
      })
    ]);

    res.json({
      calls,
      missedCount,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Error fetching call history:', error);
    res.status(500).json({ message: 'Failed to load call history' });
  }
});

// @desc    Issue authenticated LiveKit SFU room token for group voice/video calls
// @route   POST /api/calls/sfu-token
// @access  Private (Group Members)
router.post('/sfu-token', protect, async (req, res) => {
  try {
    const groupId = String(req.body.groupId || '').replace(/^group_/, '').trim();
    const callType = req.body.callType === 'video' ? 'video' : 'audio';
    if (!groupId) {
      return res.status(400).json({ message: 'groupId is required for group calls' });
    }

    const group = await ChatGroup.findById(groupId).select('name admin admins members');
    if (!group) {
      return res.status(404).json({ message: 'Group not found' });
    }
    if (!group.isGroupMember(req.user.id)) {
      return res.status(403).json({ message: 'You are not a member of this group' });
    }

    const livekitUrl = process.env.LIVEKIT_URL && process.env.LIVEKIT_URL.trim();
    const livekitKey = process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_KEY.trim();
    const livekitSecret = process.env.LIVEKIT_API_SECRET && process.env.LIVEKIT_API_SECRET.trim();

    if (!livekitUrl || !livekitKey || !livekitSecret) {
      return res.status(503).json({
        configured: false,
        sfu: 'livekit',
        message: 'Group calling SFU (LiveKit) is not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET in backend environment variables.'
      });
    }

    const roomName = `alumnex-group-${group._id}`;
    const isAdmin = group.isGroupAdmin(req.user.id);

    // LiveKit AccessToken JWT specification
    const tokenPayload = {
      iss: livekitKey,
      sub: String(req.user.id),
      name: req.user.name || 'Alumnex Member',
      metadata: JSON.stringify({ role: req.user.role, isGroupAdmin: isAdmin }),
      video: {
        roomJoin: true,
        room: roomName,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
        roomAdmin: isAdmin
      }
    };

    const sfuToken = jwt.sign(tokenPayload, livekitSecret, {
      algorithm: 'HS256',
      expiresIn: '2h'
    });

    // Record group call session for audit/history
    const callId = `grp_${group._id}_${Date.now()}`;
    await CallRecord.create({
      callId,
      caller: req.user.id,
      groupId: group._id,
      participants: [req.user.id],
      callType: 'group',
      status: 'connected',
      answeredAt: new Date()
    });

    const io = req.app.get('io');
    if (io) {
      const targetIds = new Set([
        ...(group.admin ? [String(group.admin)] : []),
        ...(group.admins || []).map(a => String(a)),
        ...(group.members || []).map(m => String(m))
      ]);
      targetIds.forEach((uid) => {
        if (uid !== String(req.user.id)) {
          io.to(uid).emit('group:call:started', {
            groupId: String(group._id),
            groupName: group.name,
            callId,
            callType,
            startedBy: { _id: String(req.user.id), name: req.user.name }
          });
        }
      });
    }

    res.json({
      configured: true,
      sfu: 'livekit',
      url: livekitUrl,
      roomName,
      callId,
      token: sfuToken,
      expiresInSeconds: 7200
    });
  } catch (error) {
    console.error('Error creating SFU group call token:', error);
    res.status(500).json({ message: 'Failed to create group call session' });
  }
});

module.exports = router;
module.exports.buildEphemeralIceServers = buildEphemeralIceServers;
