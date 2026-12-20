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

// Privacy-safe bounded in-memory WebRTC & SFU runtime diagnostics (no PII/secrets)
const runtimeCallDiagnostics = {
  turnFailures: 0,
  lastTurnError: null,
  lastTurnSuccessAt: null,
  iceFailures: 0,
  sfuFailures: 0,
  lastSfuError: null,
  lastSfuSuccessAt: null,
  setupSamplesMs: [],
  mediaUploadFailures: 0
};

function recordSetupTime(ms) {
  const num = Number(ms);
  if (!Number.isFinite(num) || num < 0 || num > 120000) return;
  runtimeCallDiagnostics.setupSamplesMs.push(Math.round(num));
  if (runtimeCallDiagnostics.setupSamplesMs.length > 50) {
    runtimeCallDiagnostics.setupSamplesMs.shift();
  }
}

function getWebRtcReadiness() {
  const sharedSecret = process.env.TURN_SHARED_SECRET?.trim();
  const rawTurnUrls = process.env.TURN_URLS?.trim();
  const meteredDomain = process.env.METERED_DOMAIN?.trim();
  const meteredApiKey = process.env.METERED_API_KEY?.trim();
  const serverTurnUrl = process.env.TURN_URL?.trim();
  const serverTurnUser = process.env.TURN_USERNAME?.trim();
  const serverTurnCred = process.env.TURN_CREDENTIAL?.trim();

  let turnProvider = 'stun-only';
  let turnConfigured = false;
  let turnUrlValid = true;
  if (sharedSecret && rawTurnUrls) {
    turnProvider = 'coturn-hmac-ephemeral';
    turnConfigured = true;
    turnUrlValid = rawTurnUrls.split(',').every(u => /^turns?:/i.test(u.trim()));
  } else if (meteredDomain && meteredApiKey) {
    turnProvider = 'metered-ephemeral-api';
    turnConfigured = true;
    const cleanDomain = meteredDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    turnUrlValid = Boolean(cleanDomain && cleanDomain.includes('.'));
  } else if (serverTurnUrl && serverTurnUser && serverTurnCred) {
    turnProvider = 'server-managed-turn';
    turnConfigured = true;
    turnUrlValid = serverTurnUrl.split(',').every(u => /^turns?:/i.test(u.trim()));
  }

  const livekitUrl = process.env.LIVEKIT_URL?.trim();
  const livekitKey = process.env.LIVEKIT_API_KEY?.trim();
  const livekitSecret = process.env.LIVEKIT_API_SECRET?.trim();
  const livekitConfigured = Boolean(livekitUrl && livekitKey && livekitSecret);
  const livekitUrlValid = !livekitConfigured || /^(wss?|https?):\/\//i.test(livekitUrl);

  const avgSetupTimeMs = runtimeCallDiagnostics.setupSamplesMs.length > 0
    ? Math.round(runtimeCallDiagnostics.setupSamplesMs.reduce((a, b) => a + b, 0) / runtimeCallDiagnostics.setupSamplesMs.length)
    : null;

  return {
    turn: {
      configured: turnConfigured,
      provider: turnProvider,
      validConfig: turnUrlValid,
      status: !turnConfigured
        ? 'unconfigured'
        : (!turnUrlValid ? 'configuration_error' : (runtimeCallDiagnostics.lastTurnError && !runtimeCallDiagnostics.lastTurnSuccessAt ? 'degraded' : 'healthy')),
      failures: runtimeCallDiagnostics.turnFailures,
      lastSuccessAt: runtimeCallDiagnostics.lastTurnSuccessAt,
      lastError: runtimeCallDiagnostics.lastTurnError
    },
    livekit: {
      configured: livekitConfigured,
      validConfig: livekitUrlValid,
      status: !livekitConfigured
        ? 'unconfigured'
        : (!livekitUrlValid ? 'configuration_error' : (runtimeCallDiagnostics.lastSfuError && !runtimeCallDiagnostics.lastSfuSuccessAt ? 'degraded' : 'healthy')),
      failures: runtimeCallDiagnostics.sfuFailures,
      lastSuccessAt: runtimeCallDiagnostics.lastSfuSuccessAt,
      lastError: runtimeCallDiagnostics.lastSfuError
    },
    telemetry: {
      iceFailures: runtimeCallDiagnostics.iceFailures,
      mediaUploadFailures: runtimeCallDiagnostics.mediaUploadFailures,
      avgSetupTimeMs
    }
  };
}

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
          runtimeCallDiagnostics.lastTurnSuccessAt = new Date().toISOString();
          runtimeCallDiagnostics.lastTurnError = null;
        }
      } catch (err) {
        runtimeCallDiagnostics.turnFailures++;
        runtimeCallDiagnostics.lastTurnError = 'Metered ephemeral API unreachable or unauthorized';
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
    runtimeCallDiagnostics.lastSfuSuccessAt = new Date().toISOString();
    runtimeCallDiagnostics.lastSfuError = null;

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

// @desc    Receive redacted client WebRTC / SFU / upload reliability metrics
// @route   POST /api/calls/telemetry
// @access  Private
router.post('/telemetry', protect, (req, res) => {
  const allowedEvents = new Set([
    'turn_allocation_failed',
    'ice_connection_failed',
    'livekit_connection_failed',
    'call_setup_measured',
    'media_upload_failed'
  ]);
  const eventType = String(req.body?.event || '').trim();
  if (!allowedEvents.has(eventType)) {
    return res.status(400).json({ message: 'Invalid telemetry event type' });
  }

  if (eventType === 'turn_allocation_failed') {
    runtimeCallDiagnostics.turnFailures++;
    runtimeCallDiagnostics.lastTurnError = 'Client TURN relay allocation failed';
  } else if (eventType === 'ice_connection_failed') {
    runtimeCallDiagnostics.iceFailures++;
  } else if (eventType === 'livekit_connection_failed') {
    runtimeCallDiagnostics.sfuFailures++;
    runtimeCallDiagnostics.lastSfuError = 'Client LiveKit connection failed';
  } else if (eventType === 'call_setup_measured') {
    recordSetupTime(req.body?.setupTimeMs);
  } else if (eventType === 'media_upload_failed') {
    runtimeCallDiagnostics.mediaUploadFailures++;
  }

  res.status(202).json({ accepted: true });
});

module.exports = router;
module.exports.buildEphemeralIceServers = buildEphemeralIceServers;
module.exports.getWebRtcReadiness = getWebRtcReadiness;
module.exports.recordSetupTime = recordSetupTime;
