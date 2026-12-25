const OTPAuth = require('otpauth');
const QRCode = require('qrcode');
const User = require('../models/User');
const MfaChallenge = require('../models/MfaChallenge');
const TrustedDevice = require('../models/TrustedDevice');
const UserSession = require('../models/UserSession');
const SecurityEvent = require('../models/SecurityEvent');
const MfaRecoveryRequest = require('../models/MfaRecoveryRequest');
const coordinationRedis = require('../utils/coordinationRedis');
const sendEmail = require('../utils/sendEmail');
const {
  sha256Hex,
  generateOpaqueToken,
  generateNumericOtp,
  hashOtp,
  verifyOtpHash,
  generateRecoveryCodes,
  hashRecoveryCode,
  encryptMfaSecret,
  decryptMfaSecret,
  maskIp,
  parseUserAgent,
  getClientIp,
  isMfaEnabled,
  isTotpEnabled,
  sanitizeMetadata
} = require('../utils/cryptoTokens');
const {
  getMfaEnabledEmail,
  getMfaDisabledEmail,
  getAuthenticatorReplacedEmail,
  getRecoveryCodeUsedEmail,
  getRecoveryCodesRegeneratedEmail,
  getPasswordChangedEmail,
  getNewTrustedDeviceEmail,
  getUnusualLoginEmail,
  getMfaRecoveryCompletedEmail,
  getMfaRecoveryApprovedEmail,
  getMfaRecoveryDeniedEmail
} = require('../utils/securityEmailTemplates');

const TOTP_ISSUER = 'Alumnex Connect';
const TOTP_DIGITS = 6;
const TOTP_PERIOD = 30;
const TOTP_WINDOW = 1; // ±1 step (30s drift tolerance)
const CHALLENGE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const ENROLL_TTL_MS = 10 * 60 * 1000; // 10 minutes
const TRUSTED_DEVICE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_MFA_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const TRUSTED_DEVICE_COOKIE = 'alumnex_trusted_device';
const RECOVERY_CODE_COUNT = 10;
const LOW_RECOVERY_CODES_THRESHOLD = 3;

const REDIS_CHALLENGE_PREFIX = 'mfa:challenge:';
const REDIS_RATELIMIT_PREFIX = 'mfa:rl:';

function getReqContext(req) {
  const rawIp = getClientIp(req);
  const ua = req?.headers?.['user-agent'] || '';
  const { deviceLabel, browser, os } = parseUserAgent(ua);
  return {
    ipPrefix: maskIp(rawIp),
    userAgent: String(ua).slice(0, 300),
    deviceLabel,
    browser,
    os,
    instanceId: coordinationRedis.instanceId || process.env.RENDER_SERVICE_NAME || 'local'
  };
}

function getTrustedDeviceCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: TRUSTED_DEVICE_TTL_MS,
    path: '/'
  };
}

function buildTotpInstance({ secretBase32, email }) {
  return new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: email || 'user',
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD,
    secret: OTPAuth.Secret.fromBase32(secretBase32)
  });
}

function formatBase32ForDisplay(secretBase32) {
  return String(secretBase32 || '').replace(/(.{4})/g, '$1 ').trim();
}

/**
 * Verifies a 6-digit TOTP code against a base32 secret and returns the exact
 * integer time-step that matched (or null if invalid). Returning the time-step
 * lets us enforce atomic replay prevention in MongoDB.
 */
function verifyTotpCode(secretBase32, candidateCode, timestampMs = Date.now()) {
  const normalized = String(candidateCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized) || !secretBase32) return null;
  try {
    const totp = buildTotpInstance({ secretBase32, email: 'verify' });
    const delta = totp.validate({
      token: normalized,
      timestamp: timestampMs,
      window: TOTP_WINDOW
    });
    if (delta === null || delta === undefined) return null;
    const currentStep = Math.floor(timestampMs / 1000 / TOTP_PERIOD);
    return currentStep + delta;
  } catch {
    return null;
  }
}

async function logSecurityEvent({ userId = null, email = '', eventType, severity = 'info', description = '', req = null, context = null, metadata = {} }) {
  try {
    const ctx = context || getReqContext(req);
    await SecurityEvent.create({
      userId,
      email: email ? String(email).toLowerCase() : '',
      eventType,
      severity,
      description: String(description || '').slice(0, 300),
      ipPrefix: ctx.ipPrefix || '',
      deviceLabel: ctx.deviceLabel || '',
      instanceId: ctx.instanceId || '',
      metadata: sanitizeMetadata(metadata)
    });
  } catch (err) {
    // Audit logging must never leak secrets or crash primary auth if unavailable
    console.warn('[SecurityEvent] Write warning:', err.message);
  }
}

function sendSecurityEmailSafe(user, emailPayload) {
  if (!user?.email || !emailPayload) return;
  sendEmail({
    email: user.email,
    subject: emailPayload.subject,
    message: emailPayload.message
  }).catch((err) => {
    console.warn('[SecurityEmail] Dispatch warning:', err.message);
  });
}

// ─── Cross-Instance Redis + MongoDB Helpers ────────────────────────────────────
async function mirrorChallengeToRedis(challengeHash, doc) {
  try {
    const client = typeof coordinationRedis.getClient === 'function' ? coordinationRedis.getClient() : null;
    if (!client || typeof client.set !== 'function' || !coordinationRedis.isReady()) return;
    const ttlSeconds = Math.max(10, Math.ceil((new Date(doc.expiresAt).getTime() - Date.now()) / 1000));
    await client.set(`${REDIS_CHALLENGE_PREFIX}${challengeHash}`, JSON.stringify({
      userId: String(doc.userId),
      purpose: doc.purpose,
      provider: doc.provider,
      expiresAt: new Date(doc.expiresAt).toISOString(),
      consumed: Boolean(doc.consumedAt)
    }), { EX: ttlSeconds });
  } catch {
    // MongoDB remains the durable source of truth across all 3 Render instances
  }
}

async function deleteChallengeFromRedis(challengeHash) {
  try {
    const client = typeof coordinationRedis.getClient === 'function' ? coordinationRedis.getClient() : null;
    if (!client || typeof client.del !== 'function' || !coordinationRedis.isReady()) return;
    await client.del(`${REDIS_CHALLENGE_PREFIX}${challengeHash}`);
  } catch {
    // non-fatal
  }
}

async function checkDistributedRateLimit(scopeKey, maxAttempts = 10, windowSeconds = 900) {
  try {
    const client = typeof coordinationRedis.getClient === 'function' ? coordinationRedis.getClient() : null;
    if (!client || typeof client.incr !== 'function' || !coordinationRedis.isReady()) {
      return { allowed: true };
    }
    const key = `${REDIS_RATELIMIT_PREFIX}${scopeKey}`;
    const count = await client.incr(key);
    if (count === 1 && typeof client.expire === 'function') {
      await client.expire(key, windowSeconds);
    }
    return { allowed: count <= maxAttempts, count };
  } catch {
    return { allowed: true };
  }
}

// ─── Challenge Lifecycle (Single-Use, Cross-Instance) ─────────────────────────
async function createChallenge({ userId, purpose, provider = 'password', ttlMs = CHALLENGE_TTL_MS, req = null, metadata = {} }) {
  const rawToken = generateOpaqueToken(32);
  const challengeIdHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + ttlMs);
  const ctx = getReqContext(req);

  const doc = await MfaChallenge.create({
    challengeIdHash,
    userId,
    purpose,
    provider,
    attempts: 0,
    maxAttempts: MAX_MFA_ATTEMPTS,
    consumedAt: null,
    expiresAt,
    ipAddress: ctx.ipPrefix,
    userAgent: ctx.userAgent,
    metadata: sanitizeMetadata(metadata)
  });

  await mirrorChallengeToRedis(challengeIdHash, doc);
  return { rawToken, expiresAt, challengeId: doc._id };
}

async function findActiveChallenge(rawToken, expectedPurposes = null) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const challengeIdHash = sha256Hex(rawToken.trim());
  const query = {
    challengeIdHash,
    consumedAt: null,
    expiresAt: { $gt: new Date() }
  };
  if (expectedPurposes) {
    query.purpose = Array.isArray(expectedPurposes) ? { $in: expectedPurposes } : expectedPurposes;
  }
  return await MfaChallenge.findOne(query);
}

async function consumeChallengeAtomic(rawToken, expectedPurposes = null) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const challengeIdHash = sha256Hex(rawToken.trim());
  const query = {
    challengeIdHash,
    consumedAt: null,
    expiresAt: { $gt: new Date() }
  };
  if (expectedPurposes) {
    query.purpose = Array.isArray(expectedPurposes) ? { $in: expectedPurposes } : expectedPurposes;
  }
  const consumed = await MfaChallenge.findOneAndUpdate(
    query,
    { $set: { consumedAt: new Date() } },
    { new: true }
  );
  await deleteChallengeFromRedis(challengeIdHash);
  return consumed;
}

async function recordChallengeFailure(challengeDoc) {
  if (!challengeDoc?._id) return { invalidated: false, remaining: 0 };
  const updated = await MfaChallenge.findOneAndUpdate(
    { _id: challengeDoc._id, consumedAt: null },
    { $inc: { attempts: 1 } },
    { new: true }
  );
  if (!updated) return { invalidated: true, remaining: 0 };
  if (updated.attempts >= (updated.maxAttempts || MAX_MFA_ATTEMPTS)) {
    await MfaChallenge.updateOne(
      { _id: updated._id },
      { $set: { consumedAt: new Date() } }
    );
    await deleteChallengeFromRedis(updated.challengeIdHash);
    return { invalidated: true, remaining: 0 };
  }
  return {
    invalidated: false,
    remaining: Math.max(0, (updated.maxAttempts || MAX_MFA_ATTEMPTS) - updated.attempts)
  };
}

// ─── Trusted Devices (30-Day Server-Verified Hashed Credentials) ──────────────
async function issueTrustedDevice(user, req = null) {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + TRUSTED_DEVICE_TTL_MS);
  const ctx = getReqContext(req);

  const device = await TrustedDevice.create({
    userId: user._id,
    tokenHash,
    deviceLabel: ctx.deviceLabel,
    browser: ctx.browser,
    os: ctx.os,
    ipPrefix: ctx.ipPrefix,
    lastUsedAt: new Date(),
    expiresAt,
    revokedAt: null
  });

  await logSecurityEvent({
    userId: user._id,
    email: user.email,
    eventType: 'TRUSTED_DEVICE_ADDED',
    severity: 'info',
    description: `Trusted device registered: ${ctx.deviceLabel}`,
    context: ctx
  });

  sendSecurityEmailSafe(user, getNewTrustedDeviceEmail(user, {
    timestamp: new Date(),
    deviceLabel: ctx.deviceLabel,
    ipPrefix: ctx.ipPrefix,
    expiresAt
  }));

  return { rawToken, device };
}

async function verifyTrustedDevice(userId, rawToken) {
  if (!userId || !rawToken || typeof rawToken !== 'string') return null;
  const tokenHash = sha256Hex(rawToken.trim());
  const device = await TrustedDevice.findOneAndUpdate(
    {
      userId,
      tokenHash,
      revokedAt: null,
      expiresAt: { $gt: new Date() }
    },
    { $set: { lastUsedAt: new Date() } },
    { new: true }
  );
  return device;
}

async function listTrustedDevices(userId, currentRawToken = null) {
  const currentHash = currentRawToken ? sha256Hex(currentRawToken.trim()) : null;
  const devices = await TrustedDevice.find({
    userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  }).sort({ lastUsedAt: -1 });

  return devices.map((d) => ({
    _id: d._id,
    deviceLabel: d.deviceLabel,
    browser: d.browser,
    os: d.os,
    ipPrefix: d.ipPrefix,
    lastUsedAt: d.lastUsedAt,
    createdAt: d.createdAt,
    expiresAt: d.expiresAt,
    isCurrent: Boolean(currentHash && d.tokenHash === currentHash)
  }));
}

async function revokeTrustedDevice(userId, deviceId) {
  const res = await TrustedDevice.findOneAndUpdate(
    { _id: deviceId, userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true }
  );
  if (res) {
    await logSecurityEvent({
      userId,
      eventType: 'TRUSTED_DEVICE_REVOKED',
      severity: 'info',
      description: `Revoked trusted device: ${res.deviceLabel}`
    });
  }
  return Boolean(res);
}

async function revokeAllTrustedDevices(userId, { reason = 'manual', context = null } = {}) {
  const res = await TrustedDevice.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  await logSecurityEvent({
    userId,
    eventType: 'ALL_TRUSTED_DEVICES_REVOKED',
    severity: 'warning',
    description: `All trusted devices revoked (${reason})`,
    context
  });
  return res.modifiedCount || 0;
}

// ─── Active Sessions Management ────────────────────────────────────────────────
async function createUserSession({ userId, authMethod = 'password', mfaVerified = false, req = null }) {
  const sessionId = generateOpaqueToken(18);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const ctx = getReqContext(req);
  try {
    await UserSession.create({
      userId,
      sessionId,
      deviceLabel: ctx.deviceLabel,
      browser: ctx.browser,
      os: ctx.os,
      ipPrefix: ctx.ipPrefix,
      authMethod,
      mfaVerified: Boolean(mfaVerified),
      lastActiveAt: new Date(),
      expiresAt,
      revokedAt: null
    });
  } catch (err) {
    console.warn('[UserSession] Could not persist session:', err.message);
  }
  return sessionId;
}

async function revokeSessionById(userId, sessionId) {
  const doc = await UserSession.findOneAndUpdate(
    { userId, sessionId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true }
  );
  if (doc) {
    await logSecurityEvent({
      userId,
      eventType: 'SESSION_REVOKED',
      severity: 'info',
      description: `Revoked active session on ${doc.deviceLabel}`
    });
  }
  return Boolean(doc);
}

async function revokeAllSessions(userId, { reason = 'manual', context = null, alsoRevokeTrustedDevices = true } = {}) {
  await User.updateOne({ _id: userId }, { $inc: { sessionVersion: 1 } });
  const sessRes = await UserSession.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  let devicesRevoked = 0;
  if (alsoRevokeTrustedDevices) {
    devicesRevoked = await revokeAllTrustedDevices(userId, { reason, context });
  }
  await logSecurityEvent({
    userId,
    eventType: 'ALL_SESSIONS_REVOKED',
    severity: 'warning',
    description: `All active sessions revoked (${reason})`,
    context
  });
  return { sessionsRevoked: sessRes.modifiedCount || 0, devicesRevoked };
}

async function listUserSessions(userId, currentSessionId = null) {
  const sessions = await UserSession.find({
    userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  }).sort({ lastActiveAt: -1 }).limit(30);

  return sessions.map((s) => ({
    sessionId: s.sessionId,
    deviceLabel: s.deviceLabel,
    browser: s.browser,
    os: s.os,
    ipPrefix: s.ipPrefix,
    authMethod: s.authMethod,
    mfaVerified: Boolean(s.mfaVerified),
    lastActiveAt: s.lastActiveAt,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    isCurrent: Boolean(currentSessionId && s.sessionId === currentSessionId)
  }));
}

// ─── TOTP Enrollment, Confirmation, Replacement, Disable ──────────────────────
async function startTotpEnrollment(userId, { req = null, isReplacement = false } = {}) {
  const user = await User.findById(userId).select('+mfa.totpSecretEncrypted +mfa.pendingTotpSecretEncrypted');
  if (!user) throw { status: 404, message: 'User not found' };

  if (!isReplacement && user.mfa?.enabled && user.mfa?.method === 'totp') {
    throw { status: 409, message: 'Authenticator app MFA is already enabled. Use replace authenticator to switch devices.' };
  }

  const secret = new OTPAuth.Secret({ size: 20 }); // 160-bit CSPRNG secret (RFC 4226/6238)
  const secretBase32 = secret.base32;
  const encryptedPending = encryptMfaSecret(secretBase32);
  const expiresAt = new Date(Date.now() + ENROLL_TTL_MS);

  const totp = buildTotpInstance({ secretBase32, email: user.email });
  const otpauthUri = totp.toString();
  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M'
  });

  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        'mfa.pendingTotpSecretEncrypted': encryptedPending,
        'mfa.pendingTotpExpiresAt': expiresAt
      }
    }
  );

  return {
    otpauthUri,
    qrCodeDataUrl,
    manualEntryKey: formatBase32ForDisplay(secretBase32),
    issuer: TOTP_ISSUER,
    accountLabel: user.email,
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD,
    expiresAt: expiresAt.toISOString()
  };
}

async function confirmTotpEnrollment(userId, code, { req = null, isReplacement = false } = {}) {
  const user = await User.findById(userId).select(
    '+mfa.pendingTotpSecretEncrypted +mfa.pendingTotpExpiresAt +mfa.totpSecretEncrypted +mfa.recoveryCodes'
  );
  if (!user) throw { status: 404, message: 'User not found' };

  const encryptedPending = user.mfa?.pendingTotpSecretEncrypted;
  const pendingExpires = user.mfa?.pendingTotpExpiresAt;

  if (!encryptedPending || !pendingExpires || new Date(pendingExpires).getTime() < Date.now()) {
    await logSecurityEvent({
      userId: user._id,
      email: user.email,
      eventType: 'MFA_SETUP_FAILED',
      severity: 'warning',
      description: 'TOTP setup confirmation failed: expired or missing pending secret',
      req
    });
    throw { status: 400, message: 'MFA setup session has expired. Please start setup again.' };
  }

  const secretBase32 = decryptMfaSecret(encryptedPending);
  const matchedStep = verifyTotpCode(secretBase32, code);
  if (matchedStep === null) {
    await logSecurityEvent({
      userId: user._id,
      email: user.email,
      eventType: 'MFA_SETUP_FAILED',
      severity: 'warning',
      description: 'Invalid TOTP verification code during enrollment',
      req
    });
    throw { status: 400, message: 'Invalid 6-digit authenticator code. Please check your device clock and try again.' };
  }

  const ctx = getReqContext(req);
  const now = new Date();
  let plainRecoveryCodes = null;
  const updateSet = {
    'mfa.enabled': true,
    'mfa.method': 'totp',
    'mfa.totpSecretEncrypted': encryptedPending,
    'mfa.lastVerifiedAt': now,
    'mfa.lastUsedTimeStep': matchedStep,
    'mfa.failedAttempts': 0,
    'mfa.lockedUntil': null,
    'mfa.setupReminderDismissedAt': null,
    'mfa.setupReminderSnoozedUntil': null,
    twoFactorEnabled: true
  };

  if (isReplacement) {
    updateSet['mfa.replacedAt'] = now;
  } else {
    updateSet['mfa.enrolledAt'] = now;
    plainRecoveryCodes = generateRecoveryCodes(RECOVERY_CODE_COUNT);
    updateSet['mfa.recoveryCodes'] = plainRecoveryCodes.map((c) => ({
      hash: hashRecoveryCode(c),
      usedAt: null,
      createdAt: now
    }));
    updateSet['mfa.recoveryCodesGeneratedAt'] = now;
  }

  await User.updateOne(
    { _id: user._id },
    {
      $set: updateSet,
      $unset: {
        'mfa.pendingTotpSecretEncrypted': '',
        'mfa.pendingTotpExpiresAt': ''
      }
    }
  );

  await logSecurityEvent({
    userId: user._id,
    email: user.email,
    eventType: isReplacement ? 'MFA_REPLACED' : 'MFA_ENABLED',
    severity: 'info',
    description: isReplacement ? 'Authenticator app replaced and verified' : 'TOTP authenticator app MFA enabled',
    context: ctx
  });

  if (plainRecoveryCodes) {
    await logSecurityEvent({
      userId: user._id,
      email: user.email,
      eventType: 'RECOVERY_CODES_GENERATED',
      severity: 'info',
      description: `Generated ${plainRecoveryCodes.length} single-use recovery codes`,
      context: ctx
    });
    sendSecurityEmailSafe(user, getMfaEnabledEmail(user, { timestamp: now, ...ctx }));
  } else {
    sendSecurityEmailSafe(user, getAuthenticatorReplacedEmail(user, { timestamp: now, ...ctx }));
  }

  return {
    enabled: true,
    method: 'totp',
    enrolledAt: isReplacement ? user.mfa?.enrolledAt : now,
    replacedAt: isReplacement ? now : null,
    ...(plainRecoveryCodes ? { recoveryCodes: plainRecoveryCodes, remainingRecoveryCodes: plainRecoveryCodes.length } : {})
  };
}

/**
 * Atomic TOTP verification with replay protection & lockout.
 * Safe across all 3 Render backend instances sharing MongoDB.
 */
async function verifyUserTotpAtomic(userId, code, { req = null, purpose = 'login' } = {}) {
  const ipKey = `ip:${maskIp(getClientIp(req))}:${purpose}`;
  const acctKey = `acct:${userId}:${purpose}`;
  const [ipRl, acctRl] = await Promise.all([
    checkDistributedRateLimit(ipKey, 20, 900),
    checkDistributedRateLimit(acctKey, 10, 900)
  ]);
  if (!ipRl.allowed || !acctRl.allowed) {
    throw { status: 429, message: 'Too many verification attempts. Please wait 15 minutes and try again.' };
  }

  const user = await User.findById(userId).select(
    '+mfa.totpSecretEncrypted +mfa.lastUsedTimeStep +mfa.failedAttempts +mfa.lockedUntil'
  );
  if (!user || !isTotpEnabled(user) || !user.mfa?.totpSecretEncrypted) {
    throw { status: 400, message: 'Authenticator app MFA is not enabled on this account.' };
  }

  if (user.mfa.lockedUntil && new Date(user.mfa.lockedUntil).getTime() > Date.now()) {
    throw { status: 429, message: 'Too many failed verification attempts. Please try again later.' };
  }

  const secretBase32 = decryptMfaSecret(user.mfa.totpSecretEncrypted);
  const matchedStep = verifyTotpCode(secretBase32, code);

  if (matchedStep === null) {
    const updated = await User.findByIdAndUpdate(
      user._id,
      { $inc: { 'mfa.failedAttempts': 1 } },
      { new: true }
    ).select('+mfa.failedAttempts +mfa.lockedUntil');

    const attempts = updated?.mfa?.failedAttempts || 1;
    if (attempts >= MAX_MFA_ATTEMPTS) {
      await User.updateOne(
        { _id: user._id },
        { $set: { 'mfa.lockedUntil': new Date(Date.now() + LOCKOUT_MS), 'mfa.failedAttempts': 0 } }
      );
      await logSecurityEvent({
        userId: user._id,
        email: user.email,
        eventType: 'MFA_FAILED',
        severity: 'critical',
        description: 'Account MFA temporarily locked after 5 consecutive failed TOTP attempts',
        req
      });
      sendSecurityEmailSafe(user, getUnusualLoginEmail(user, {
        timestamp: new Date(),
        ...getReqContext(req),
        reason: 'We temporarily locked two-factor authentication checks for 15 minutes after 5 consecutive invalid codes.'
      }));
      throw { status: 429, message: 'Maximum failed attempts exceeded. MFA verification is locked for 15 minutes.' };
    }

    await logSecurityEvent({
      userId: user._id,
      email: user.email,
      eventType: 'MFA_FAILED',
      severity: 'warning',
      description: `Invalid TOTP code during ${purpose}`,
      req,
      metadata: { attemptsRemaining: Math.max(0, MAX_MFA_ATTEMPTS - attempts) }
    });
    throw { status: 400, message: `Invalid verification code. ${Math.max(0, MAX_MFA_ATTEMPTS - attempts)} attempt(s) remaining.` };
  }

  // Atomic replay prevention: only accept strictly newer TOTP time-step
  const consumedUser = await User.findOneAndUpdate(
    {
      _id: user._id,
      $or: [
        { 'mfa.lastUsedTimeStep': { $lt: matchedStep } },
        { 'mfa.lastUsedTimeStep': null },
        { 'mfa.lastUsedTimeStep': { $exists: false } }
      ]
    },
    {
      $set: {
        'mfa.lastUsedTimeStep': matchedStep,
        'mfa.lastVerifiedAt': new Date(),
        'mfa.failedAttempts': 0,
        'mfa.lockedUntil': null
      }
    },
    { new: true }
  );

  if (!consumedUser) {
    await logSecurityEvent({
      userId: user._id,
      email: user.email,
      eventType: 'MFA_FAILED',
      severity: 'warning',
      description: 'Rejected replayed or concurrent TOTP code for same time-step',
      req
    });
    throw { status: 400, message: 'This code has already been used. Please wait for the next 6-digit code from your authenticator app.' };
  }

  return consumedUser;
}

/**
 * Atomic single-use recovery code consumption.
 * Safe against concurrent replay across all 3 Render instances.
 */
async function verifyAndConsumeRecoveryCode(userId, rawCode, { req = null } = {}) {
  const hash = hashRecoveryCode(rawCode);
  if (!hash || String(rawCode || '').replace(/[^A-Za-z0-9]/g, '').length < 8) {
    throw { status: 400, message: 'Invalid recovery code format.' };
  }

  const userBefore = await User.findById(userId).select('+mfa.lockedUntil +mfa.failedAttempts +mfa.recoveryCodes');
  if (!userBefore || !isTotpEnabled(userBefore)) {
    throw { status: 400, message: 'Recovery codes are not configured for this account.' };
  }

  if (userBefore.mfa?.lockedUntil && new Date(userBefore.mfa.lockedUntil).getTime() > Date.now()) {
    throw { status: 429, message: 'Too many failed verification attempts. Please try again later.' };
  }

  const consumed = await User.findOneAndUpdate(
    {
      _id: userId,
      'mfa.recoveryCodes': { $elemMatch: { hash, usedAt: null } }
    },
    {
      $set: {
        'mfa.recoveryCodes.$.usedAt': new Date(),
        'mfa.lastVerifiedAt': new Date(),
        'mfa.failedAttempts': 0,
        'mfa.lockedUntil': null
      }
    },
    { new: true }
  ).select('+mfa.recoveryCodes');

  if (!consumed) {
    await User.updateOne({ _id: userId }, { $inc: { 'mfa.failedAttempts': 1 } });
    await logSecurityEvent({
      userId,
      email: userBefore.email,
      eventType: 'RECOVERY_CODE_FAILED',
      severity: 'warning',
      description: 'Invalid or already-used recovery code presented',
      req
    });
    throw { status: 400, message: 'Invalid or already used recovery code.' };
  }

  const remainingCount = (consumed.mfa?.recoveryCodes || []).filter((c) => !c.usedAt).length;
  const ctx = getReqContext(req);

  await logSecurityEvent({
    userId,
    email: consumed.email,
    eventType: 'RECOVERY_CODE_USED',
    severity: 'warning',
    description: `Single-use recovery code consumed (${remainingCount} remaining)`,
    context: ctx,
    metadata: { remainingCount }
  });

  sendSecurityEmailSafe(consumed, getRecoveryCodeUsedEmail(consumed, {
    timestamp: new Date(),
    remainingCount,
    ...ctx
  }));

  return {
    user: consumed,
    remainingCount,
    lowCodesWarning: remainingCount <= LOW_RECOVERY_CODES_THRESHOLD
  };
}

async function regenerateRecoveryCodes(userId, { totpCode, password, req = null } = {}) {
  const user = await User.findById(userId).select('+password +mfa.totpSecretEncrypted +mfa.recoveryCodes');
  if (!user) throw { status: 404, message: 'User not found' };
  if (!isTotpEnabled(user)) {
    throw { status: 400, message: 'Enable authenticator app MFA before regenerating recovery codes.' };
  }

  // Require strong reauthentication: valid TOTP code (and password if provided)
  await verifyUserTotpAtomic(user._id, totpCode, { req, purpose: 'regenerate_codes' });
  if (password) {
    const match = await user.comparePassword(password);
    if (!match) throw { status: 401, message: 'Current password is incorrect.' };
  }

  const now = new Date();
  const plainCodes = generateRecoveryCodes(RECOVERY_CODE_COUNT);
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        'mfa.recoveryCodes': plainCodes.map((c) => ({ hash: hashRecoveryCode(c), usedAt: null, createdAt: now })),
        'mfa.recoveryCodesGeneratedAt': now
      }
    }
  );

  const ctx = getReqContext(req);
  await logSecurityEvent({
    userId: user._id,
    email: user.email,
    eventType: 'RECOVERY_CODES_GENERATED',
    severity: 'info',
    description: 'Recovery codes regenerated; previous codes invalidated',
    context: ctx
  });
  sendSecurityEmailSafe(user, getRecoveryCodesRegeneratedEmail(user, { timestamp: now, ...ctx }));

  return { recoveryCodes: plainCodes, remainingRecoveryCodes: plainCodes.length, generatedAt: now };
}

async function disableMfa(userId, { totpCode, recoveryCode, password, req = null } = {}) {
  const user = await User.findById(userId).select('+password +mfa.totpSecretEncrypted +mfa.recoveryCodes');
  if (!user) throw { status: 404, message: 'User not found' };

  if (user.role === 'admin') {
    throw { status: 403, message: 'Administrators cannot disable MFA because MFA is mandatory for admin accounts.' };
  }
  if (!isMfaEnabled(user)) {
    throw { status: 400, message: 'MFA is already disabled on this account.' };
  }

  // Strong reauthentication required
  if (password) {
    const match = await user.comparePassword(password);
    if (!match) throw { status: 401, message: 'Current password is incorrect.' };
  }

  if (isTotpEnabled(user)) {
    if (totpCode) {
      await verifyUserTotpAtomic(user._id, totpCode, { req, purpose: 'disable_mfa' });
    } else if (recoveryCode) {
      await verifyAndConsumeRecoveryCode(user._id, recoveryCode, { req });
    } else {
      throw { status: 400, message: 'Enter your 6-digit authenticator code or a recovery code to disable MFA.' };
    }
  } else if (!password) {
    throw { status: 400, message: 'Current password is required to disable 2FA.' };
  }

  const now = new Date();
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        twoFactorEnabled: false,
        'mfa.enabled': false,
        'mfa.method': 'none',
        'mfa.recoveryCodes': [],
        'mfa.disabledAt': now,
        'mfa.failedAttempts': 0,
        'mfa.lockedUntil': null
      },
      $unset: {
        'mfa.totpSecretEncrypted': '',
        'mfa.pendingTotpSecretEncrypted': '',
        'mfa.pendingTotpExpiresAt': '',
        'mfa.lastUsedTimeStep': '',
        twoFactorOtp: '',
        twoFactorOtpExpires: '',
        twoFactorOtpAttempts: ''
      }
    }
  );

  const ctx = getReqContext(req);
  await revokeAllTrustedDevices(user._id, { reason: 'mfa_disabled', context: ctx });
  await logSecurityEvent({
    userId: user._id,
    email: user.email,
    eventType: 'MFA_DISABLED',
    severity: 'critical',
    description: 'Two-factor authentication disabled by authenticated owner',
    context: ctx
  });
  sendSecurityEmailSafe(user, getMfaDisabledEmail(user, { timestamp: now, ...ctx }));

  return { disabled: true };
}

async function getMfaStatus(userId) {
  const user = await User.findById(userId).select('+mfa.recoveryCodes');
  if (!user) throw { status: 404, message: 'User not found' };

  const unusedCodes = (user.mfa?.recoveryCodes || []).filter((c) => !c.usedAt).length;
  const trustedDevicesCount = await TrustedDevice.countDocuments({
    userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  });
  const activeSessionsCount = await UserSession.countDocuments({
    userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  });

  const totpActive = isTotpEnabled(user);
  const legacyActive = Boolean(!totpActive && user.twoFactorEnabled);

  return {
    enabled: totpActive || legacyActive,
    totpEnabled: totpActive,
    legacyTwoFactorEnabled: legacyActive,
    method: totpActive ? 'totp' : (legacyActive ? (user.phoneVerified ? 'sms' : 'email') : 'none'),
    mandatoryByRole: user.role === 'admin',
    enrolledAt: user.mfa?.enrolledAt || null,
    lastVerifiedAt: user.mfa?.lastVerifiedAt || null,
    replacedAt: user.mfa?.replacedAt || null,
    disabledAt: user.mfa?.disabledAt || null,
    remainingRecoveryCodes: totpActive ? unusedCodes : 0,
    lowCodesWarning: totpActive && unusedCodes <= LOW_RECOVERY_CODES_THRESHOLD,
    recoveryCodesGeneratedAt: user.mfa?.recoveryCodesGeneratedAt || null,
    trustedDevicesCount,
    activeSessionsCount,
    setupReminderDismissedAt: user.mfa?.setupReminderDismissedAt || null,
    setupReminderSnoozedUntil: user.mfa?.setupReminderSnoozedUntil || null
  };
}

// ─── Lost Authenticator + Lost Recovery Codes Workflow (Phase 8C) ─────────────
async function initiateAccountRecovery(email, reason = '', req = null) {
  const genericMsg = 'If an account with MFA enabled matches that email, a verification code has been sent to start the recovery review process.';
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail) return { message: genericMsg };

  const user = await User.findOne({ email: normalizedEmail });
  if (!user || !isMfaEnabled(user)) {
    return { message: genericMsg };
  }

  const otp = generateNumericOtp(6);
  const now = new Date();
  const isHighRisk = user.role === 'admin' || (user.passwordChangedAt && (Date.now() - new Date(user.passwordChangedAt).getTime()) < 7 * 24 * 60 * 60 * 1000);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7-day request window
  const ctx = getReqContext(req);

  await MfaRecoveryRequest.create({
    userId: user._id,
    email: user.email,
    status: 'pending_email',
    riskLevel: isHighRisk ? 'high' : 'standard',
    emailOtpHash: hashOtp(otp),
    emailOtpExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
    emailOtpAttempts: 0,
    reason: String(reason || '').slice(0, 500),
    ipPrefix: ctx.ipPrefix,
    deviceLabel: ctx.deviceLabel,
    expiresAt
  });

  await logSecurityEvent({
    userId: user._id,
    email: user.email,
    eventType: 'RECOVERY_REQUESTED',
    severity: isHighRisk ? 'critical' : 'warning',
    description: `Lost-authenticator recovery request initiated (risk=${isHighRisk ? 'high' : 'standard'})`,
    context: ctx
  });

  sendEmail({
    email: user.email,
    subject: 'Alumnex Connect — Verify Account Recovery Request',
    message: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2>Account Recovery Email Verification</h2>
        <p>We received a request to recover access to your Alumnex Connect account without your authenticator app or recovery codes.</p>
        <p>Your 6-digit email verification code is: <strong style="font-size: 22px; letter-spacing: 3px;">${otp}</strong></p>
        <p>This code expires in 15 minutes.</p>
        <p><strong>Important:</strong> Verifying your email does NOT disable MFA immediately. Your request will be reviewed by the Alumnex Connect security team.</p>
      </div>
    `
  }).catch((err) => console.warn('[RecoveryEmail] Dispatch warning:', err.message));

  return { message: genericMsg };
}

async function verifyRecoveryEmail(email, otp, additionalVerificationNote = '', req = null) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const request = await MfaRecoveryRequest.findOne({
    email: normalizedEmail,
    status: 'pending_email',
    expiresAt: { $gt: new Date() }
  })
    .sort({ createdAt: -1 })
    .select('+emailOtpHash +emailOtpExpiresAt +emailOtpAttempts');

  if (!request || !request.emailOtpHash || !request.emailOtpExpiresAt || new Date(request.emailOtpExpiresAt).getTime() < Date.now()) {
    throw { status: 400, message: 'Invalid or expired recovery verification code.' };
  }

  if ((request.emailOtpAttempts || 0) >= 5) {
    request.status = 'expired';
    request.emailOtpHash = undefined;
    await request.save();
    throw { status: 400, message: 'Maximum verification attempts exceeded. Please submit a new recovery request.' };
  }

  if (!verifyOtpHash(request.emailOtpHash, otp)) {
    request.emailOtpAttempts = (request.emailOtpAttempts || 0) + 1;
    await request.save();
    throw { status: 400, message: `Invalid verification code. ${Math.max(0, 5 - request.emailOtpAttempts)} attempt(s) remaining.` };
  }

  // CRITICAL: Do NOT disable MFA here! Advance to manual security team review.
  request.status = 'pending_review';
  request.emailVerifiedAt = new Date();
  request.emailOtpHash = undefined;
  request.emailOtpExpiresAt = undefined;
  if (additionalVerificationNote) {
    request.additionalVerificationNote = String(additionalVerificationNote).slice(0, 500);
  }
  await request.save();

  await logSecurityEvent({
    userId: request.userId,
    email: request.email,
    eventType: 'RECOVERY_EMAIL_VERIFIED',
    severity: 'warning',
    description: 'Recovery email verified; queued for manual security review (MFA remains active)',
    req
  });

  return {
    status: 'pending_review',
    riskLevel: request.riskLevel,
    message: 'Email verified. For your security, MFA remains enabled until your recovery request is reviewed and approved by our security team.'
  };
}

async function reviewRecoveryRequest({ requestId, reviewerUser, decision, reviewNote = '', req = null }) {
  if (!['approve', 'deny'].includes(decision)) {
    throw { status: 400, message: 'Decision must be approve or deny.' };
  }
  const request = await MfaRecoveryRequest.findById(requestId);
  if (!request) throw { status: 404, message: 'Recovery request not found.' };
  if (request.status !== 'pending_review') {
    throw { status: 409, message: `Recovery request is in status "${request.status}" and cannot be reviewed.` };
  }
  if (String(request.userId) === String(reviewerUser._id)) {
    throw { status: 403, message: 'You cannot review or approve your own account recovery request.' };
  }

  const targetUser = await User.findById(request.userId);
  if (!targetUser) throw { status: 404, message: 'Target user not found.' };

  const now = new Date();
  request.reviewedBy = reviewerUser._id;
  request.reviewedAt = now;
  request.reviewNote = String(reviewNote || '').slice(0, 500);

  if (decision === 'approve') {
    const completionToken = generateOpaqueToken(32);
    const completionExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
    request.status = 'approved';
    request.completionTokenHash = sha256Hex(completionToken);
    request.completionTokenExpiresAt = completionExpires;
    await request.save();

    await logSecurityEvent({
      userId: targetUser._id,
      email: targetUser.email,
      eventType: 'RECOVERY_APPROVED',
      severity: 'critical',
      description: `MFA recovery approved by admin ${reviewerUser.email}`,
      req
    });

    sendSecurityEmailSafe(targetUser, getMfaRecoveryApprovedEmail(targetUser, {
      timestamp: now,
      expiresAt: completionExpires,
      completionToken
    }));

    return { status: 'approved', requestId: request._id };
  }

  request.status = 'denied';
  await request.save();

  await logSecurityEvent({
    userId: targetUser._id,
    email: targetUser.email,
    eventType: 'RECOVERY_DENIED',
    severity: 'warning',
    description: `MFA recovery denied by admin ${reviewerUser.email}`,
    req
  });

  sendSecurityEmailSafe(targetUser, getMfaRecoveryDeniedEmail(targetUser, {
    timestamp: now,
    reviewNote: request.reviewNote
  }));

  return { status: 'denied', requestId: request._id };
}

async function completeAccountRecovery(completionToken, req = null) {
  if (!completionToken || typeof completionToken !== 'string') {
    throw { status: 400, message: 'Recovery completion token is required.' };
  }
  const tokenHash = sha256Hex(completionToken.trim());
  const request = await MfaRecoveryRequest.findOneAndUpdate(
    {
      completionTokenHash: tokenHash,
      status: 'approved',
      completionTokenExpiresAt: { $gt: new Date() }
    },
    {
      $set: { status: 'completed', completedAt: new Date() },
      $unset: { completionTokenHash: '', completionTokenExpiresAt: '' }
    },
    { new: true }
  );

  if (!request) {
    throw { status: 400, message: 'Invalid, expired, or already used recovery completion link.' };
  }

  const user = await User.findById(request.userId);
  if (!user) throw { status: 404, message: 'Account not found.' };

  // Reset MFA & revoke all sessions and trusted devices
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        twoFactorEnabled: false,
        'mfa.enabled': false,
        'mfa.method': 'none',
        'mfa.recoveryCodes': [],
        'mfa.disabledAt': new Date(),
        'mfa.failedAttempts': 0,
        'mfa.lockedUntil': null
      },
      $unset: {
        'mfa.totpSecretEncrypted': '',
        'mfa.pendingTotpSecretEncrypted': '',
        'mfa.pendingTotpExpiresAt': '',
        'mfa.lastUsedTimeStep': '',
        twoFactorOtp: '',
        twoFactorOtpExpires: '',
        twoFactorOtpAttempts: ''
      },
      $inc: { sessionVersion: 1 }
    }
  );

  const ctx = getReqContext(req);
  await revokeAllSessions(user._id, { reason: 'mfa_recovery_completed', context: ctx, alsoRevokeTrustedDevices: true });

  await logSecurityEvent({
    userId: user._id,
    email: user.email,
    eventType: 'RECOVERY_COMPLETED',
    severity: 'critical',
    description: 'Approved MFA account recovery completed; all sessions and devices revoked',
    context: ctx
  });

  sendSecurityEmailSafe(user, getMfaRecoveryCompletedEmail(user, { timestamp: new Date(), ...ctx }));

  return {
    recovered: true,
    requiresReenroll: user.role === 'admin',
    message: user.role === 'admin'
      ? 'Account recovery completed. As an administrator, you will be required to enroll a new authenticator app on your next sign-in.'
      : 'Account recovery completed. All previous sessions and trusted devices were signed out. Please log in and set up a new authenticator app.'
  };
}

module.exports = {
  TOTP_ISSUER,
  TOTP_DIGITS,
  TOTP_PERIOD,
  TOTP_WINDOW,
  TRUSTED_DEVICE_COOKIE,
  TRUSTED_DEVICE_TTL_MS,
  CHALLENGE_TTL_MS,
  LOW_RECOVERY_CODES_THRESHOLD,
  getReqContext,
  getTrustedDeviceCookieOptions,
  verifyTotpCode,
  logSecurityEvent,
  sendSecurityEmailSafe,
  checkDistributedRateLimit,
  createChallenge,
  findActiveChallenge,
  consumeChallengeAtomic,
  recordChallengeFailure,
  issueTrustedDevice,
  verifyTrustedDevice,
  listTrustedDevices,
  revokeTrustedDevice,
  revokeAllTrustedDevices,
  createUserSession,
  revokeSessionById,
  revokeAllSessions,
  listUserSessions,
  startTotpEnrollment,
  confirmTotpEnrollment,
  verifyUserTotpAtomic,
  verifyAndConsumeRecoveryCode,
  regenerateRecoveryCodes,
  disableMfa,
  getMfaStatus,
  initiateAccountRecovery,
  verifyRecoveryEmail,
  reviewRecoveryRequest,
  completeAccountRecovery,
  getPasswordChangedEmail
};
