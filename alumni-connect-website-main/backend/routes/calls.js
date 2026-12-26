const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const twilio = require('twilio');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { iceConfigLimiter, sfuTokenLimiter } = require('../middleware/rateLimiters');
const CallRecord = require('../models/CallRecord');
const ChatGroup = require('../models/ChatGroup');
const cache = require('../utils/cache');

const DEFAULT_STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

const DEFAULT_TWILIO_TTL_SECONDS = 1800;
const DEFAULT_TWILIO_TIMEOUT_MS = 5000;
const TWILIO_MAX_RETRIES = 2;

// Privacy-safe bounded in-memory WebRTC & SFU runtime diagnostics (no PII/secrets)
const runtimeCallDiagnostics = {
  turnFailures: 0,
  lastTurnError: null,
  lastTurnSuccessAt: null,
  lastTurnFailureAt: null,
  iceFailures: 0,
  sfuFailures: 0,
  lastSfuError: null,
  lastSfuSuccessAt: null,
  setupSamplesMs: [],
  mediaUploadFailures: 0,
  audioAutoplayBlocked: 0,
  micPermissionDenied: 0,
  remoteAudioMissing: 0,
  callConnectionFailures: 0
};

// Track dynamic Twilio cache keys so reset/tests can purge cleanly
const activeTwilioCacheKeys = new Set();

function resetRuntimeCallDiagnostics() {
  runtimeCallDiagnostics.turnFailures = 0;
  runtimeCallDiagnostics.lastTurnError = null;
  runtimeCallDiagnostics.lastTurnSuccessAt = null;
  runtimeCallDiagnostics.lastTurnFailureAt = null;
  runtimeCallDiagnostics.iceFailures = 0;
  runtimeCallDiagnostics.sfuFailures = 0;
  runtimeCallDiagnostics.lastSfuError = null;
  runtimeCallDiagnostics.lastSfuSuccessAt = null;
  runtimeCallDiagnostics.setupSamplesMs = [];
  runtimeCallDiagnostics.mediaUploadFailures = 0;
  runtimeCallDiagnostics.audioAutoplayBlocked = 0;
  runtimeCallDiagnostics.micPermissionDenied = 0;
  runtimeCallDiagnostics.remoteAudioMissing = 0;
  runtimeCallDiagnostics.callConnectionFailures = 0;
}

async function clearIceCache() {
  const keys = Array.from(activeTwilioCacheKeys);
  activeTwilioCacheKeys.clear();
  await Promise.all(keys.map(k => cache.del(k).catch(() => {})));
}

function recordSetupTime(ms) {
  const num = Number(ms);
  if (!Number.isFinite(num) || num < 0 || num > 120000) return;
  runtimeCallDiagnostics.setupSamplesMs.push(Math.round(num));
  if (runtimeCallDiagnostics.setupSamplesMs.length > 50) {
    runtimeCallDiagnostics.setupSamplesMs.shift();
  }
}

function getTwilioConfig() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim() || '';
  const apiKey = process.env.TWILIO_API_KEY?.trim() || '';
  const apiSecret = process.env.TWILIO_API_SECRET?.trim() || '';
  const anySet = Boolean(accountSid || apiKey || apiSecret);
  const allSet = Boolean(accountSid && apiKey && apiSecret);
  const sidValid = /^AC[A-Za-z0-9_-]{6,}$/i.test(accountSid);
  const apiKeyValid = /^SK[A-Za-z0-9_-]{6,}$/i.test(apiKey);
  const secretValid = apiSecret.length >= 8;

  return {
    accountSid,
    apiKey,
    apiSecret,
    anySet,
    allSet,
    valid: allSet && sidValid && apiKeyValid && secretValid
  };
}

function resolveTwilioTtlSeconds() {
  const raw = Number(process.env.TWILIO_TURN_TTL_SECONDS || process.env.TURN_TTL_SECONDS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_TWILIO_TTL_SECONDS;
  return Math.min(86400, Math.max(60, Math.floor(raw)));
}

function resolveTwilioTimeoutMs() {
  const raw = Number(process.env.TWILIO_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_TWILIO_TIMEOUT_MS;
  return Math.min(15000, Math.max(50, Math.floor(raw)));
}

function sanitizeTurnError(err) {
  const status = err?.status || err?.statusCode || err?.response?.status;
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();

  if (status === 401 || status === 403 || code === '20003' || msg.includes('authenticate')) {
    return 'Twilio NTS authentication failed (401/403)';
  }
  if (status === 400 || msg.includes('must start with ac') || msg.includes('invalid')) {
    return 'Twilio NTS configuration or SID rejected';
  }
  if (status === 429 || code === '20429' || msg.includes('rate limit')) {
    return 'Twilio NTS rate limit exceeded (429)';
  }
  if (code === 'ETIMEDOUT' || code === 'ECONNABORTED' || msg.includes('timed out') || msg.includes('timeout')) {
    return 'Twilio NTS request timed out';
  }
  return 'Twilio NTS API unreachable or transient failure';
}

function isTransientTwilioError(err) {
  const status = err?.status || err?.statusCode || err?.response?.status;
  if (status && status < 500 && status !== 429) {
    return false;
  }
  const msg = String(err?.message || '').toLowerCase();
  if (msg.includes('must start with ac') || msg.includes('authenticate')) {
    return false;
  }
  return true;
}

function normalizeTwilioIceServers(rawServers) {
  if (!Array.isArray(rawServers)) return [];
  const normalized = [];
  for (const entry of rawServers) {
    if (!entry) continue;
    const urls = entry.urls || entry.url;
    if (!urls) continue;
    const item = { urls };
    if (entry.username) item.username = String(entry.username);
    if (entry.credential) item.credential = String(entry.credential);
    normalized.push(item);
  }
  return normalized;
}

function getWebRtcReadiness() {
  const sharedSecret = process.env.TURN_SHARED_SECRET?.trim();
  const rawTurnUrls = process.env.TURN_URLS?.trim();
  const twilioCfg = getTwilioConfig();
  const serverTurnUrl = process.env.TURN_URL?.trim();
  const serverTurnUser = process.env.TURN_USERNAME?.trim();
  const serverTurnCred = process.env.TURN_CREDENTIAL?.trim();

  let turnProvider = 'stun-only';
  let turnConfigured = false;
  let turnConfigValid = true;
  let configErrorMsg = null;

  if (sharedSecret && rawTurnUrls) {
    turnProvider = 'coturn-hmac-ephemeral';
    turnConfigured = true;
    turnConfigValid = rawTurnUrls.split(',').every(u => /^turns?:/i.test(u.trim()));
  } else if (twilioCfg.anySet) {
    turnProvider = 'twilio';
    turnConfigured = twilioCfg.allSet;
    turnConfigValid = twilioCfg.valid;
    if (!twilioCfg.valid) {
      configErrorMsg = 'Incomplete or invalid Twilio NTS configuration (requires AC* TWILIO_ACCOUNT_SID, SK* TWILIO_API_KEY, and TWILIO_API_SECRET)';
    }
  } else if (serverTurnUrl && serverTurnUser && serverTurnCred) {
    turnProvider = 'server-managed-turn';
    turnConfigured = true;
    turnConfigValid = serverTurnUrl.split(',').every(u => /^turns?:/i.test(u.trim()));
  }

  const livekitUrl = process.env.LIVEKIT_URL?.trim();
  const livekitKey = process.env.LIVEKIT_API_KEY?.trim();
  const livekitSecret = process.env.LIVEKIT_API_SECRET?.trim();
  const livekitConfigured = Boolean(livekitUrl && livekitKey && livekitSecret);
  const livekitUrlValid = !livekitConfigured || /^(wss?|https?):\/\//i.test(livekitUrl);

  const avgSetupTimeMs = runtimeCallDiagnostics.setupSamplesMs.length > 0
    ? Math.round(runtimeCallDiagnostics.setupSamplesMs.reduce((a, b) => a + b, 0) / runtimeCallDiagnostics.setupSamplesMs.length)
    : null;

  const isDegraded = Boolean(runtimeCallDiagnostics.lastTurnError);
  let turnStatus = 'unconfigured';
  if (turnConfigured || twilioCfg.anySet) {
    if (!turnConfigValid) {
      turnStatus = 'configuration_error';
    } else if (isDegraded) {
      turnStatus = 'degraded';
    } else {
      turnStatus = 'healthy';
    }
  }

  return {
    turn: {
      configured: Boolean(turnConfigured && turnConfigValid),
      provider: turnProvider,
      validConfig: turnConfigValid,
      credentialServiceReady: Boolean(turnConfigured && turnConfigValid && !isDegraded),
      status: turnStatus,
      failures: runtimeCallDiagnostics.turnFailures,
      lastSuccessAt: runtimeCallDiagnostics.lastTurnSuccessAt,
      lastFailureAt: runtimeCallDiagnostics.lastTurnFailureAt,
      lastError: configErrorMsg || runtimeCallDiagnostics.lastTurnError
    },
    livekit: {
      configured: livekitConfigured,
      validConfig: livekitUrlValid,
      status: !livekitConfigured
        ? 'unconfigured'
        : (!livekitUrlValid ? 'configuration_error' : (runtimeCallDiagnostics.lastSfuError ? 'degraded' : 'healthy')),
      failures: runtimeCallDiagnostics.sfuFailures,
      lastSuccessAt: runtimeCallDiagnostics.lastSfuSuccessAt,
      lastError: runtimeCallDiagnostics.lastSfuError
    },
    telemetry: {
      iceFailures: runtimeCallDiagnostics.iceFailures,
      mediaUploadFailures: runtimeCallDiagnostics.mediaUploadFailures,
      audioAutoplayBlocked: runtimeCallDiagnostics.audioAutoplayBlocked,
      micPermissionDenied: runtimeCallDiagnostics.micPermissionDenied,
      remoteAudioMissing: runtimeCallDiagnostics.remoteAudioMissing,
      callConnectionFailures: runtimeCallDiagnostics.callConnectionFailures,
      avgSetupTimeMs
    }
  };
}

async function fetchTwilioIceTokenWithRetry(twilioCfg, ttlSeconds, timeoutMs) {
  let lastErr = null;
  for (let attempt = 1; attempt <= TWILIO_MAX_RETRIES + 1; attempt++) {
    try {
      const client = twilio(twilioCfg.apiKey, twilioCfg.apiSecret, {
        accountSid: twilioCfg.accountSid,
        timeout: timeoutMs
      });

      const tokenPromise = client.tokens.create({ ttl: ttlSeconds });
      const timeoutPromise = new Promise((_, reject) => {
        const timer = setTimeout(() => {
          const timeoutErr = new Error('Twilio NTS request timed out');
          timeoutErr.code = 'ETIMEDOUT';
          reject(timeoutErr);
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      });

      const token = await Promise.race([tokenPromise, timeoutPromise]);
      const rawIceServers = token?.iceServers || token?.ice_servers || [];
      const normalized = normalizeTwilioIceServers(rawIceServers);
      if (normalized.length === 0) {
        throw new Error('Twilio NTS returned an empty ICE server list');
      }

      const effectiveTtl = Math.max(
        60,
        Math.min(86400, Number(token?.ttl) || ttlSeconds)
      );
      return {
        iceServers: normalized,
        ttlSeconds: effectiveTtl
      };
    } catch (err) {
      lastErr = err;
      if (attempt > TWILIO_MAX_RETRIES || !isTransientTwilioError(err)) {
        throw err;
      }
      const backoffMs = process.env.NODE_ENV === 'test' ? 15 * attempt : 150 * attempt;
      await new Promise(resolve => setTimeout(resolve, backoffMs));
    }
  }
  throw lastErr;
}

/**
 * Generates short-lived Coturn REST API HMAC-SHA1 credentials
 * (`use-auth-secret` specification) or fetches ephemeral Twilio NTS credentials server-side.
 * Permanent TURN secrets and Twilio API keys are NEVER sent directly to clients.
 */
async function buildEphemeralIceServers(userId) {
  const iceServers = [...DEFAULT_STUN_SERVERS];
  let turnConfigured = false;
  let turnProvider = 'stun-only';
  let turnStatus = 'unconfigured';
  let turnDegraded = false;
  let turnError = null;
  let configuredProvider = 'stun-only';
  let ttlSeconds = null;
  let expiresAt = null;

  // Option A: Coturn REST shared-secret HMAC-SHA1 ephemeral credentials
  const sharedSecret = process.env.TURN_SHARED_SECRET && process.env.TURN_SHARED_SECRET.trim();
  const rawTurnUrls = process.env.TURN_URLS && process.env.TURN_URLS.trim();
  if (sharedSecret && rawTurnUrls) {
    const resolvedTtl = Math.min(86400, Math.max(300, Number(process.env.TURN_TTL_SECONDS) || 3600));
    const unixExpiry = Math.floor(Date.now() / 1000) + resolvedTtl;
    const username = `${unixExpiry}:${String(userId)}`;
    const credential = crypto.createHmac('sha1', sharedSecret).update(username).digest('base64');

    const urls = rawTurnUrls.split(',').map(u => u.trim()).filter(Boolean);
    if (urls.length > 0) {
      iceServers.push({ urls, username, credential });
      turnConfigured = true;
      turnProvider = 'coturn-hmac-ephemeral';
      configuredProvider = 'coturn-hmac-ephemeral';
      turnStatus = 'healthy';
      ttlSeconds = resolvedTtl;
      expiresAt = new Date(Date.now() + resolvedTtl * 1000).toISOString();
    }
  }

  // Option B: Twilio Network Traversal Service (NTS) short-lived ephemeral credentials
  const twilioCfg = getTwilioConfig();
  if (!turnConfigured && twilioCfg.anySet) {
    configuredProvider = 'twilio';
    const requestedTtl = resolveTwilioTtlSeconds();

    if (!twilioCfg.valid) {
      runtimeCallDiagnostics.turnFailures++;
      runtimeCallDiagnostics.lastTurnFailureAt = new Date().toISOString();
      runtimeCallDiagnostics.lastTurnError = 'Incomplete or invalid Twilio NTS configuration (requires AC* TWILIO_ACCOUNT_SID, SK* TWILIO_API_KEY, and TWILIO_API_SECRET)';
      turnDegraded = true;
      turnStatus = 'configuration_error';
      turnError = runtimeCallDiagnostics.lastTurnError;
    } else {
      const credFingerprint = crypto
        .createHash('sha256')
        .update(`${twilioCfg.accountSid}:${twilioCfg.apiKey}:${twilioCfg.apiSecret}`)
        .digest('hex')
        .slice(0, 12);
      const cacheKey = `turn:twilio:nts:${credFingerprint}:${requestedTtl}`;
      if (activeTwilioCacheKeys.size > 100) activeTwilioCacheKeys.clear();
      activeTwilioCacheKeys.add(cacheKey);

      let cachedEntry = await cache.get(cacheKey);
      const safetyBufferMs = 30 * 1000;
      if (cachedEntry && (!Array.isArray(cachedEntry.iceServers) || !cachedEntry.expiresAtMs || Date.now() >= cachedEntry.expiresAtMs - safetyBufferMs)) {
        cachedEntry = null;
        await cache.del(cacheKey).catch(() => {});
      }

      if (!cachedEntry) {
        try {
          const timeoutMs = resolveTwilioTimeoutMs();
          const result = await fetchTwilioIceTokenWithRetry(twilioCfg, requestedTtl, timeoutMs);
          const issuedAtMs = Date.now();
          const expiresAtMs = issuedAtMs + result.ttlSeconds * 1000;
          cachedEntry = {
            iceServers: result.iceServers,
            ttlSeconds: result.ttlSeconds,
            expiresAtMs
          };

          // Never cache temporary credentials up to or past their expiry
          const cacheTtlSeconds = result.ttlSeconds - 60;
          if (cacheTtlSeconds > 0) {
            await cache.set(cacheKey, cachedEntry, cacheTtlSeconds);
          }

          runtimeCallDiagnostics.lastTurnSuccessAt = new Date(issuedAtMs).toISOString();
          runtimeCallDiagnostics.lastTurnError = null;
        } catch (err) {
          runtimeCallDiagnostics.turnFailures++;
          runtimeCallDiagnostics.lastTurnFailureAt = new Date().toISOString();
          const sanitized = sanitizeTurnError(err);
          runtimeCallDiagnostics.lastTurnError = sanitized;
          turnDegraded = true;
          turnStatus = 'degraded';
          turnError = sanitized;
          console.warn('[Calls/TURN] Twilio NTS ephemeral token generation failed:', sanitized);
        }
      }

      if (cachedEntry && Array.isArray(cachedEntry.iceServers) && cachedEntry.iceServers.length > 0) {
        const remainingSeconds = Math.max(1, Math.floor((cachedEntry.expiresAtMs - Date.now()) / 1000));
        cachedEntry.iceServers.forEach(entry => {
          if (entry && entry.urls) iceServers.push(entry);
        });
        turnConfigured = true;
        turnProvider = 'twilio';
        turnStatus = 'healthy';
        turnDegraded = false;
        turnError = null;
        ttlSeconds = remainingSeconds;
        expiresAt = new Date(cachedEntry.expiresAtMs).toISOString();
      }
    }
  }

  // Option C: Self-hosted/external TURN with server-minted runtime proxy config
  const serverTurnUrl = process.env.TURN_URL && process.env.TURN_URL.trim();
  const serverTurnUser = process.env.TURN_USERNAME && process.env.TURN_USERNAME.trim();
  const serverTurnCred = process.env.TURN_CREDENTIAL && process.env.TURN_CREDENTIAL.trim();
  if (!turnConfigured && !turnDegraded && serverTurnUrl && serverTurnUser && serverTurnCred) {
    iceServers.push({
      urls: serverTurnUrl.split(',').map(u => u.trim()).filter(Boolean),
      username: serverTurnUser,
      credential: serverTurnCred
    });
    turnConfigured = true;
    turnProvider = 'server-managed-turn';
    configuredProvider = 'server-managed-turn';
    turnStatus = 'healthy';
    ttlSeconds = 3600;
    expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
  }

  return {
    iceServers,
    turnConfigured,
    turnProvider,
    configuredProvider,
    turnStatus,
    degraded: turnDegraded,
    turnError,
    ttlSeconds,
    expiresAt
  };
}

// @desc    Get time-limited WebRTC ICE/TURN server configuration
// @route   GET /api/calls/ice-config
// @access  Private (JWT-protected & rate-limited)
router.get('/ice-config', protect, iceConfigLimiter, async (req, res) => {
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

function getGroupMemberIdSet(group) {
  return new Set([
    ...(group?.admin ? [String(group.admin._id || group.admin)] : []),
    ...(Array.isArray(group?.admins) ? group.admins.map(a => String(a._id || a)) : []),
    ...(Array.isArray(group?.members) ? group.members.map(m => String(m._id || m)) : [])
  ]);
}

function getLiveKitHttpBaseUrl(wsUrl) {
  if (!wsUrl) return null;
  return String(wsUrl).trim().replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://').replace(/\/+$/, '');
}

/**
 * Server-side LiveKit Twirp RoomService revocation so a removed/departed group
 * member cannot continue publishing or subscribing inside an active room.
 */
async function revokeLiveKitParticipant(groupId, userId) {
  const livekitUrl = process.env.LIVEKIT_URL?.trim();
  const livekitKey = process.env.LIVEKIT_API_KEY?.trim();
  const livekitSecret = process.env.LIVEKIT_API_SECRET?.trim();
  const httpBase = getLiveKitHttpBaseUrl(livekitUrl);
  if (!httpBase || !livekitKey || !livekitSecret || !groupId || !userId) {
    return { attempted: false, reason: 'livekit_unconfigured' };
  }

  const roomName = `alumnex-group-${String(groupId).replace(/^group_/, '').trim()}`;
  const adminToken = jwt.sign(
    {
      iss: livekitKey,
      sub: 'alumnex-server-admin',
      video: { roomAdmin: true, room: roomName }
    },
    livekitSecret,
    { algorithm: 'HS256', expiresIn: '2m' }
  );

  try {
    await axios.post(
      `${httpBase}/twirp/livekit.RoomService/RemoveParticipant`,
      { room: roomName, identity: String(userId) },
      {
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json'
        },
        timeout: 3000
      }
    );
    return { attempted: true, removed: true };
  } catch (err) {
    return { attempted: true, removed: false, status: err?.response?.status || null };
  }
}

// @desc    Inspect whether a group currently has an active LiveKit SFU call
// @route   GET /api/calls/group/:groupId/active
// @access  Private (Group Members)
router.get('/group/:groupId/active', protect, async (req, res) => {
  try {
    const groupId = String(req.params.groupId || '').replace(/^group_/, '').trim();
    if (!groupId) {
      return res.status(400).json({ message: 'groupId is required' });
    }
    const group = await ChatGroup.findById(groupId).select('name avatar admin admins members');
    if (!group) {
      return res.status(404).json({ message: 'Group not found' });
    }
    if (!group.isGroupMember(req.user.id)) {
      return res.status(403).json({ message: 'You are not a member of this group' });
    }

    const activeCall = await CallRecord.findOne({
      groupId: group._id,
      callType: 'group',
      status: 'connected',
      createdAt: { $gte: new Date(Date.now() - 4 * 60 * 60 * 1000) }
    })
      .sort({ createdAt: -1 })
      .populate('caller', 'name photo');

    if (!activeCall) {
      return res.json({ active: false });
    }

    res.json({
      active: true,
      callId: activeCall.callId,
      groupId: String(group._id),
      groupName: group.name,
      callType: activeCall.endReason === 'video' ? 'video' : 'audio',
      participantCount: Array.isArray(activeCall.participants) ? activeCall.participants.length : 1,
      startedAt: activeCall.answeredAt || activeCall.createdAt,
      startedBy: activeCall.caller ? {
        _id: String(activeCall.caller._id),
        name: activeCall.caller.name,
        photo: activeCall.caller.photo || null
      } : null
    });
  } catch (error) {
    console.error('Error checking active group call:', error);
    res.status(500).json({ message: 'Failed to inspect active group call' });
  }
});

// @desc    Issue authenticated LiveKit SFU room token for group voice/video calls
// @route   POST /api/calls/sfu-token
// @access  Private (Group Members)
router.post('/sfu-token', protect, sfuTokenLimiter, async (req, res) => {
  try {
    const groupId = String(req.body.groupId || '').replace(/^group_/, '').trim();
    const callType = req.body.callType === 'video' ? 'video' : 'audio';
    if (!groupId) {
      return res.status(400).json({ message: 'groupId is required for group calls' });
    }

    const group = await ChatGroup.findById(groupId).select('name avatar admin admins members');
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
      metadata: JSON.stringify({ role: req.user.role, isGroupAdmin: isAdmin, photo: req.user.photo || null }),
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

    // Join existing active group call session if one exists (prevents duplicates), otherwise create new one
    let session = await CallRecord.findOne({
      groupId: group._id,
      callType: 'group',
      status: 'connected',
      createdAt: { $gte: new Date(Date.now() - 4 * 60 * 60 * 1000) }
    }).sort({ createdAt: -1 });

    let isNewSession = false;
    if (!session) {
      isNewSession = true;
      const callId = `grp_${group._id}_${Date.now()}`;
      session = await CallRecord.create({
        callId,
        caller: req.user.id,
        groupId: group._id,
        participants: [req.user.id],
        callType: 'group',
        status: 'connected',
        answeredAt: new Date(),
        endReason: callType
      });
    } else {
      session = await CallRecord.findOneAndUpdate(
        { _id: session._id },
        { $addToSet: { participants: req.user.id } },
        { returnDocument: 'after' }
      );
    }

    const participantCount = Array.isArray(session.participants) ? session.participants.length : 1;
    const io = req.app.get('io');
    if (io) {
      const targetIds = getGroupMemberIdSet(group);
      targetIds.forEach((uid) => {
        if (isNewSession && uid !== String(req.user.id)) {
          io.to(uid).emit('group:call:started', {
            groupId: String(group._id),
            groupName: group.name,
            groupAvatar: group.avatar || null,
            callId: session.callId,
            callType,
            participantCount,
            startedBy: {
              _id: String(req.user.id),
              name: req.user.name,
              photo: req.user.photo || null
            }
          });
        }
        io.to(uid).emit('group:call:participants', {
          groupId: String(group._id),
          callId: session.callId,
          participantCount
        });
      });
    }

    res.json({
      configured: true,
      sfu: 'livekit',
      url: livekitUrl,
      roomName,
      callId: session.callId,
      callType: session.endReason === 'video' ? 'video' : callType,
      isNewSession,
      participantCount,
      token: sfuToken,
      expiresInSeconds: 7200
    });
  } catch (error) {
    console.error('Error creating SFU group call token:', error);
    res.status(500).json({ message: 'Failed to create group call session' });
  }
});

// @desc    Record participant leaving an active LiveKit group call (terminates room if empty)
// @route   POST /api/calls/sfu-leave
// @access  Private
router.post('/sfu-leave', protect, async (req, res) => {
  try {
    const groupId = String(req.body?.groupId || '').replace(/^group_/, '').trim();
    const callId = req.body?.callId ? String(req.body.callId).trim() : null;
    if (!groupId && !callId) {
      return res.status(400).json({ message: 'groupId or callId is required' });
    }

    const filter = callId
      ? { callId, callType: 'group', status: 'connected' }
      : { groupId, callType: 'group', status: 'connected' };

    let session = await CallRecord.findOneAndUpdate(
      filter,
      { $pull: { participants: req.user.id } },
      { returnDocument: 'after' }
    );

    if (!session) {
      return res.json({ success: true, active: false, participantCount: 0 });
    }

    const remainingCount = Array.isArray(session.participants) ? session.participants.length : 0;
    const resolvedGroupId = String(session.groupId || groupId);
    const group = await ChatGroup.findById(resolvedGroupId).select('admin admins members');
    const io = req.app.get('io');

    if (remainingCount === 0) {
      const endedAt = new Date();
      const durationSeconds = session.answeredAt
        ? Math.max(0, Math.round((endedAt.getTime() - new Date(session.answeredAt).getTime()) / 1000))
        : 0;
      session.status = 'ended';
      session.endedAt = endedAt;
      session.durationSeconds = durationSeconds;
      session.endReason = 'completed';
      session.endedBy = req.user.id;
      await session.save();

      if (io && group) {
        getGroupMemberIdSet(group).forEach((uid) => {
          io.to(uid).emit('group:call:ended', {
            groupId: resolvedGroupId,
            callId: session.callId,
            durationSeconds
          });
        });
      }
      return res.json({ success: true, active: false, callId: session.callId, participantCount: 0, durationSeconds });
    }

    if (io && group) {
      getGroupMemberIdSet(group).forEach((uid) => {
        io.to(uid).emit('group:call:participants', {
          groupId: resolvedGroupId,
          callId: session.callId,
          participantCount: remainingCount
        });
      });
    }

    res.json({ success: true, active: true, callId: session.callId, participantCount: remainingCount });
  } catch (error) {
    console.error('Error recording group call leave:', error);
    res.status(500).json({ message: 'Failed to leave group call' });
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
    'media_upload_failed',
    'audio_autoplay_blocked',
    'microphone_permission_denied',
    'remote_audio_missing',
    'call_connection_failed'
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
  } else if (eventType === 'audio_autoplay_blocked') {
    runtimeCallDiagnostics.audioAutoplayBlocked++;
  } else if (eventType === 'microphone_permission_denied') {
    runtimeCallDiagnostics.micPermissionDenied++;
  } else if (eventType === 'remote_audio_missing') {
    runtimeCallDiagnostics.remoteAudioMissing++;
  } else if (eventType === 'call_connection_failed') {
    runtimeCallDiagnostics.callConnectionFailures++;
  }

  res.status(202).json({ accepted: true });
});

module.exports = router;
module.exports.buildEphemeralIceServers = buildEphemeralIceServers;
module.exports.getWebRtcReadiness = getWebRtcReadiness;
module.exports.recordSetupTime = recordSetupTime;
module.exports.resetRuntimeCallDiagnostics = resetRuntimeCallDiagnostics;
module.exports.clearIceCache = clearIceCache;
module.exports.normalizeTwilioIceServers = normalizeTwilioIceServers;
module.exports.revokeLiveKitParticipant = revokeLiveKitParticipant;
