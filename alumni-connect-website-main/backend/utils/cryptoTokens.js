const crypto = require('crypto');
const { encrypt, decrypt, parseKey } = require('./encryption');

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No ambiguous 0/O/1/I

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/**
 * Constant-time string comparison via SHA-256 digests so input length
 * and prefix timing never leak secret characters.
 */
function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function generateNumericOtp(digits = 6) {
  const min = Math.pow(10, digits - 1);
  const max = Math.pow(10, digits);
  return crypto.randomInt(min, max).toString();
}

/**
 * Stores a hashed OTP with a versioned prefix so verification supports both
 * newly hashed OTPs and legacy plaintext mock fixtures in existing unit tests.
 */
function hashOtp(otp) {
  return `sha256:${sha256Hex(String(otp).trim())}`;
}

function verifyOtpHash(storedOtp, candidateOtp) {
  if (!storedOtp || !candidateOtp) return false;
  const candidate = String(candidateOtp).trim();
  const stored = String(storedOtp).trim();
  if (stored.startsWith('sha256:')) {
    return timingSafeEqualStr(stored.slice(7), sha256Hex(candidate));
  }
  return timingSafeEqualStr(stored, candidate);
}

function normalizeRecoveryCode(code) {
  return String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function generateRecoveryCode() {
  const chars = [];
  for (let i = 0; i < 12; i += 1) {
    chars.push(RECOVERY_ALPHABET[crypto.randomInt(0, RECOVERY_ALPHABET.length)]);
  }
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

function generateRecoveryCodes(count = 10) {
  const codes = new Set();
  while (codes.size < count) {
    codes.add(generateRecoveryCode());
  }
  return Array.from(codes);
}

function hashRecoveryCode(code) {
  return sha256Hex(normalizeRecoveryCode(code));
}

/**
 * Checks whether a persistent encryption key is configured (required in
 * production so all three Render backends encrypt/decrypt TOTP seeds identically).
 */
function hasPersistentEncryptionKey() {
  const raw = process.env.ENCRYPTION_KEY || process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY;
  return Boolean(parseKey(raw));
}

function encryptMfaSecret(secret) {
  if (!secret || typeof secret !== 'string') {
    throw new Error('Invalid TOTP secret');
  }
  if (process.env.NODE_ENV === 'production' && !hasPersistentEncryptionKey()) {
    throw new Error('CRITICAL: ENCRYPTION_KEY must be configured in production before encrypting MFA secrets.');
  }
  return encrypt(secret);
}

function decryptMfaSecret(cipherText) {
  if (!cipherText || typeof cipherText !== 'string') return null;
  if (process.env.NODE_ENV === 'production' && !hasPersistentEncryptionKey()) {
    throw new Error('CRITICAL: ENCRYPTION_KEY must be configured in production to decrypt MFA secrets.');
  }
  return decrypt(cipherText);
}

function maskIp(ip = '') {
  const clean = String(ip || '').split(',')[0].trim().replace(/^::ffff:/, '');
  if (!clean) return '';
  if (clean.includes(':')) {
    const parts = clean.split(':').filter(Boolean);
    return `${parts.slice(0, 3).join(':')}:*`;
  }
  const parts = clean.split('.');
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
  }
  return clean.slice(0, 32);
}

function parseUserAgent(ua = '') {
  const raw = String(ua || '');
  let browser = 'Unknown browser';
  if (/Edg\//i.test(raw)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(raw)) browser = 'Opera';
  else if (/Chrome\//i.test(raw) && !/Edg\//i.test(raw)) browser = 'Chrome';
  else if (/Firefox\//i.test(raw)) browser = 'Firefox';
  else if (/Safari\//i.test(raw) && !/Chrome\//i.test(raw)) browser = 'Safari';
  else if (/Capacitor|wv\)/i.test(raw)) browser = 'Alumnex Mobile';

  let os = 'Unknown OS';
  if (/Windows NT/i.test(raw)) os = 'Windows';
  else if (/Android/i.test(raw)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(raw)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(raw)) os = 'macOS';
  else if (/Linux/i.test(raw)) os = 'Linux';

  const deviceLabel = (browser === 'Unknown browser' && os === 'Unknown OS')
    ? 'Web Browser'
    : `${browser} on ${os}`;

  return { deviceLabel, browser, os };
}

function getClientIp(req) {
  if (!req) return '';
  return String(
    req.headers?.['x-forwarded-for'] ||
    req.ip ||
    req.socket?.remoteAddress ||
    ''
  ).split(',')[0].trim();
}

function isMfaEnabled(user) {
  if (!user) return false;
  return Boolean(user.mfa?.enabled || user.twoFactorEnabled);
}

function isTotpEnabled(user) {
  if (!user) return false;
  return Boolean(user.mfa?.enabled && user.mfa?.method === 'totp');
}

const REDACTED_KEYS = new Set([
  'password', 'currentpassword', 'newpassword', 'confirmpassword',
  'otp', 'totp', 'code', 'token', 'secret', 'totpsecret',
  'totpsecretencrypted', 'pendingtotpsecretencrypted',
  'recoverycode', 'recoverycodes', 'challenge', 'preauthchallenge',
  'devicetoken', 'authorization', 'cookie', 'hash', 'apikey'
]);

function sanitizeMetadata(meta) {
  if (!meta || typeof meta !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(meta)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = typeof v === 'string' ? v.slice(0, 200) : v;
    } else if (v instanceof Date) {
      out[k] = v.toISOString();
    }
  }
  return out;
}

module.exports = {
  sha256Hex,
  timingSafeEqualStr,
  generateOpaqueToken,
  generateNumericOtp,
  hashOtp,
  verifyOtpHash,
  normalizeRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCode,
  hasPersistentEncryptionKey,
  encryptMfaSecret,
  decryptMfaSecret,
  maskIp,
  parseUserAgent,
  getClientIp,
  isMfaEnabled,
  isTotpEnabled,
  sanitizeMetadata
};
