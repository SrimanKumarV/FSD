const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { protect } = require('../middleware/auth');
const User = require('../models/User');
const SecurityEvent = require('../models/SecurityEvent');
const mfaService = require('../services/mfaService');
const authService = require('../services/authService');
const {
  mfaVerifyLimiter,
  mfaEnrollLimiter,
  mfaRecoveryLimiter
} = require('../middleware/rateLimiters');
const { createDatabaseReadyMiddleware } = require('../middleware/dbReady');

router.use(createDatabaseReadyMiddleware(User));

const setTokenCookie = (res, token) => {
  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
};

const getChallengeTokenFromReq = (req) => (
  req.body?.mfaChallengeToken ||
  req.body?.challengeToken ||
  req.headers['x-mfa-challenge'] ||
  req.cookies?.mfa_challenge ||
  null
);

const clearChallengeCookies = (res) => {
  const opts = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'
  };
  res.clearCookie('mfa_challenge', opts);
  res.clearCookie('pre_auth_challenge', opts);
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// PUBLIC CHALLENGE-AUTHENTICATED ENDPOINTS (Opaque single-use challenge token)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * @route   POST /api/mfa/verify
 * @desc    Verify 6-digit TOTP code against active login/OAuth MFA challenge
 * @access  Public (requires valid opaque MfaChallenge token)
 */
router.post('/verify', mfaVerifyLimiter, [
  body('code', 'A valid 6-digit authenticator code is required').isString().trim(),
  body('trustDevice').optional().isBoolean()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const challengeToken = getChallengeTokenFromReq(req);
    const challenge = await mfaService.findActiveChallenge(challengeToken, ['login', 'oauth_login']);
    if (!challenge) {
      return res.status(401).json({
        message: 'Your verification session has expired or is invalid. Please sign in again.',
        code: 'MFA_CHALLENGE_EXPIRED'
      });
    }

    const user = await User.findById(challenge.userId);
    if (!user || !user.isActive || user.isSuspended) {
      return res.status(401).json({ message: 'Unable to complete verification.', code: 'USER_UNAVAILABLE' });
    }

    try {
      await mfaService.verifyUserTotpAtomic(user._id, req.body.code, {
        req,
        purpose: challenge.purpose
      });
    } catch (verifyErr) {
      const failure = await mfaService.recordChallengeFailure(challenge);
      if (failure.invalidated) {
        clearChallengeCookies(res);
        return res.status(verifyErr.status || 400).json({
          message: 'Maximum failed verification attempts exceeded. Please sign in again.',
          code: 'MFA_CHALLENGE_INVALIDATED'
        });
      }
      return res.status(verifyErr.status || 400).json({
        message: verifyErr.message || 'Invalid verification code.',
        code: 'MFA_INVALID_CODE',
        attemptsRemaining: failure.remaining
      });
    }

    // Consume challenge atomically across all 3 Render instances
    const consumed = await mfaService.consumeChallengeAtomic(challengeToken, ['login', 'oauth_login']);
    if (!consumed) {
      return res.status(401).json({
        message: 'This verification challenge was already used. Please sign in again.',
        code: 'MFA_CHALLENGE_REUSED'
      });
    }

    await user.updateLastActive().catch(() => {});

    // Issue optional 30-day trusted device cookie (non-admin only)
    let trustedDeviceIssued = false;
    if (req.body.trustDevice && user.role !== 'admin') {
      const { rawToken } = await mfaService.issueTrustedDevice(user, req);
      res.cookie(mfaService.TRUSTED_DEVICE_COOKIE, rawToken, mfaService.getTrustedDeviceCookieOptions());
      trustedDeviceIssued = true;
    }

    const { token } = await authService.generateSessionToken(user, {
      authMethod: 'totp',
      mfaVerified: true,
      req
    });

    await mfaService.logSecurityEvent({
      userId: user._id,
      email: user.email,
      eventType: 'MFA_VERIFIED',
      severity: 'info',
      description: `TOTP MFA verified after ${challenge.provider} login`,
      req
    });
    await mfaService.logSecurityEvent({
      userId: user._id,
      email: user.email,
      eventType: 'LOGIN_SUCCESS',
      severity: 'info',
      description: `MFA-protected login succeeded (${challenge.provider})`,
      req
    });

    clearChallengeCookies(res);
    setTokenCookie(res, token);

    return res.json({
      success: true,
      token,
      user: typeof user.getPrivateProfile === 'function' ? user.getPrivateProfile() : user.getPublicProfile(),
      trustedDeviceIssued,
      message: 'Login successful'
    });
  } catch (error) {
    console.error('MFA verify error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Verification failed' });
  }
});

/**
 * @route   POST /api/mfa/recovery-code
 * @desc    Complete login using a single-use recovery code
 * @access  Public (requires valid opaque MfaChallenge token)
 */
router.post('/recovery-code', mfaVerifyLimiter, [
  body('recoveryCode', 'Recovery code is required').isString().trim().isLength({ min: 8, max: 32 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const challengeToken = getChallengeTokenFromReq(req);
    const challenge = await mfaService.findActiveChallenge(challengeToken, ['login', 'oauth_login']);
    if (!challenge) {
      return res.status(401).json({
        message: 'Your verification session has expired or is invalid. Please sign in again.',
        code: 'MFA_CHALLENGE_EXPIRED'
      });
    }

    let consumedResult;
    try {
      consumedResult = await mfaService.verifyAndConsumeRecoveryCode(challenge.userId, req.body.recoveryCode, { req });
    } catch (verifyErr) {
      const failure = await mfaService.recordChallengeFailure(challenge);
      if (failure.invalidated) {
        clearChallengeCookies(res);
        return res.status(verifyErr.status || 400).json({
          message: 'Maximum failed verification attempts exceeded. Please sign in again.',
          code: 'MFA_CHALLENGE_INVALIDATED'
        });
      }
      return res.status(verifyErr.status || 400).json({
        message: verifyErr.message || 'Invalid or already used recovery code.',
        attemptsRemaining: failure.remaining
      });
    }

    const consumedChallenge = await mfaService.consumeChallengeAtomic(challengeToken, ['login', 'oauth_login']);
    if (!consumedChallenge) {
      return res.status(401).json({
        message: 'This verification challenge was already used. Please sign in again.',
        code: 'MFA_CHALLENGE_REUSED'
      });
    }

    const user = consumedResult.user;
    await user.updateLastActive().catch(() => {});

    const { token } = await authService.generateSessionToken(user, {
      authMethod: 'recovery_code',
      mfaVerified: true,
      req
    });

    clearChallengeCookies(res);
    setTokenCookie(res, token);

    return res.json({
      success: true,
      token,
      user: typeof user.getPrivateProfile === 'function' ? user.getPrivateProfile() : user.getPublicProfile(),
      usedRecoveryCode: true,
      remainingRecoveryCodes: consumedResult.remainingCount,
      lowCodesWarning: consumedResult.lowCodesWarning,
      message: 'Signed in with recovery code. Consider replacing your authenticator app and regenerating codes in Settings → Security.'
    });
  } catch (error) {
    console.error('MFA recovery code error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Recovery code verification failed' });
  }
});

/**
 * @route   POST /api/mfa/setup-required/start
 * @desc    Mandatory MFA enrollment initiation for administrator accounts during login
 * @access  Public (requires valid opaque mfa_setup challenge token)
 */
router.post('/setup-required/start', mfaEnrollLimiter, async (req, res) => {
  try {
    const challengeToken = getChallengeTokenFromReq(req);
    const challenge = await mfaService.findActiveChallenge(challengeToken, 'mfa_setup');
    if (!challenge) {
      return res.status(401).json({
        message: 'Your MFA setup session has expired. Please sign in again.',
        code: 'MFA_CHALLENGE_EXPIRED'
      });
    }

    const enrollment = await mfaService.startTotpEnrollment(challenge.userId, { req, isReplacement: false });
    return res.json({ success: true, ...enrollment });
  } catch (error) {
    console.error('Mandatory MFA setup start error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not start MFA setup' });
  }
});

/**
 * @route   POST /api/mfa/setup-required/confirm
 * @desc    Complete mandatory admin MFA enrollment and issue authenticated session + recovery codes
 * @access  Public (requires valid opaque mfa_setup challenge token)
 */
router.post('/setup-required/confirm', mfaVerifyLimiter, [
  body('code', 'A valid 6-digit authenticator code is required').isString().trim()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const challengeToken = getChallengeTokenFromReq(req);
    const challenge = await mfaService.findActiveChallenge(challengeToken, 'mfa_setup');
    if (!challenge) {
      return res.status(401).json({
        message: 'Your MFA setup session has expired. Please sign in again.',
        code: 'MFA_CHALLENGE_EXPIRED'
      });
    }

    const confirmResult = await mfaService.confirmTotpEnrollment(challenge.userId, req.body.code, { req, isReplacement: false });
    await mfaService.consumeChallengeAtomic(challengeToken, 'mfa_setup');

    const user = await User.findById(challenge.userId);
    const { token } = await authService.generateSessionToken(user, {
      authMethod: 'totp',
      mfaVerified: true,
      req
    });

    clearChallengeCookies(res);
    setTokenCookie(res, token);

    return res.json({
      success: true,
      token,
      user: typeof user.getPrivateProfile === 'function' ? user.getPrivateProfile() : user.getPublicProfile(),
      mfa: confirmResult,
      recoveryCodes: confirmResult.recoveryCodes,
      message: 'Authenticator app enabled! Save your recovery codes securely.'
    });
  } catch (error) {
    console.error('Mandatory MFA setup confirm error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not verify MFA setup code' });
  }
});

/**
 * @route   POST /api/mfa/recovery/initiate
 * @desc    Start lost-authenticator + lost-recovery-codes process (non-enumerating, never disables MFA directly)
 * @access  Public
 */
router.post('/recovery/initiate', mfaRecoveryLimiter, [
  body('email', 'A valid email address is required').isEmail().normalizeEmail(),
  body('reason').optional().isString().trim().isLength({ max: 500 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const result = await mfaService.initiateAccountRecovery(req.body.email, req.body.reason || '', req);
    return res.json({ success: true, ...result });
  } catch (error) {
    console.error('Account recovery initiate error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not initiate recovery request' });
  }
});

/**
 * @route   POST /api/mfa/recovery/verify-email
 * @desc    Verify email ownership for a recovery request and move it to manual review (MFA stays ENABLED)
 * @access  Public
 */
router.post('/recovery/verify-email', mfaVerifyLimiter, [
  body('email', 'Valid email is required').isEmail().normalizeEmail(),
  body('otp', '6-digit verification code is required').isString().trim().isLength({ min: 6, max: 6 }),
  body('additionalVerificationNote').optional().isString().trim().isLength({ max: 500 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const result = await mfaService.verifyRecoveryEmail(
      req.body.email,
      req.body.otp,
      req.body.additionalVerificationNote || '',
      req
    );
    return res.json({ success: true, ...result });
  } catch (error) {
    console.error('Account recovery email verify error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Email verification failed' });
  }
});

/**
 * @route   POST /api/mfa/recovery/complete
 * @desc    Complete an admin-approved MFA recovery using the single-use email token
 * @access  Public
 */
router.post('/recovery/complete', mfaRecoveryLimiter, [
  body('token', 'Recovery completion token is required').isString().trim().isLength({ min: 16 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const result = await mfaService.completeAccountRecovery(req.body.token, req);
    return res.json({ success: true, ...result });
  } catch (error) {
    console.error('Account recovery complete error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Recovery completion failed' });
  }
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// AUTHENTICATED SECURITY MANAGEMENT ENDPOINTS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * @route   GET /api/mfa/status
 * @desc    Get safe MFA status metadata (never returns secrets or hashes)
 * @access  Private
 */
router.get('/status', protect, async (req, res) => {
  try {
    const status = await mfaService.getMfaStatus(req.user._id);
    return res.json({ success: true, ...status });
  } catch (error) {
    console.error('MFA status error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not load MFA status' });
  }
});

/**
 * @route   POST /api/mfa/enroll/start
 * @desc    Begin optional TOTP enrollment (generates secret, otpauth URI, QR data URL)
 * @access  Private
 */
router.post('/enroll/start', protect, mfaEnrollLimiter, async (req, res) => {
  try {
    const enrollment = await mfaService.startTotpEnrollment(req.user._id, { req, isReplacement: false });
    return res.json({ success: true, ...enrollment });
  } catch (error) {
    console.error('MFA enroll start error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not start MFA setup' });
  }
});

/**
 * @route   POST /api/mfa/enroll/confirm
 * @desc    Verify first 6-digit TOTP code, activate MFA, and return 10 recovery codes ONCE
 * @access  Private
 */
router.post('/enroll/confirm', protect, mfaVerifyLimiter, [
  body('code', 'A valid 6-digit authenticator code is required').isString().trim()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const result = await mfaService.confirmTotpEnrollment(req.user._id, req.body.code, { req, isReplacement: false });
    // Refresh token claim so current session now carries mfa: true
    const user = await User.findById(req.user._id);
    const { token } = await authService.generateSessionToken(user, {
      authMethod: 'totp',
      mfaVerified: true,
      req
    });
    setTokenCookie(res, token);

    return res.json({
      success: true,
      ...result,
      token,
      user: typeof user.getPrivateProfile === 'function' ? user.getPrivateProfile() : user.getPublicProfile(),
      message: 'Authenticator app MFA enabled successfully. Save your recovery codes securely.'
    });
  } catch (error) {
    console.error('MFA enroll confirm error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not confirm MFA setup' });
  }
});

/**
 * @route   POST /api/mfa/enroll/dismiss-reminder
 * @desc    Snooze or dismiss the unobtrusive MFA setup banner
 * @access  Private
 */
router.post('/enroll/dismiss-reminder', protect, [
  body('mode').optional().isIn(['snooze', 'dismiss'])
], async (req, res) => {
  try {
    const mode = req.body.mode || 'snooze';
    const update = mode === 'dismiss'
      ? { 'mfa.setupReminderDismissedAt': new Date() }
      : { 'mfa.setupReminderSnoozedUntil': new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) };

    await User.updateOne({ _id: req.user._id }, { $set: update });
    return res.json({ success: true, mode });
  } catch (error) {
    return res.status(500).json({ message: 'Could not update reminder preference' });
  }
});

/**
 * @route   POST /api/mfa/replace/start
 * @desc    Reauthenticate with current TOTP/recovery code and start authenticator replacement
 * @access  Private
 */
router.post('/replace/start', protect, mfaEnrollLimiter, async (req, res) => {
  try {
    const { currentCode, recoveryCode, password } = req.body || {};
    const user = await User.findById(req.user._id).select('+password');
    if (password) {
      const ok = await user.comparePassword(password);
      if (!ok) return res.status(401).json({ message: 'Current password is incorrect.' });
    }
    if (currentCode) {
      await mfaService.verifyUserTotpAtomic(req.user._id, currentCode, { req, purpose: 'replace_start' });
    } else if (recoveryCode) {
      await mfaService.verifyAndConsumeRecoveryCode(req.user._id, recoveryCode, { req });
    } else {
      return res.status(400).json({ message: 'Current authenticator code or recovery code is required to replace your authenticator.' });
    }

    const enrollment = await mfaService.startTotpEnrollment(req.user._id, { req, isReplacement: true });
    return res.json({ success: true, ...enrollment });
  } catch (error) {
    console.error('MFA replace start error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not start authenticator replacement' });
  }
});

/**
 * @route   POST /api/mfa/replace/confirm
 * @desc    Verify new authenticator app code and atomically rotate secret
 * @access  Private
 */
router.post('/replace/confirm', protect, mfaVerifyLimiter, [
  body('code', 'A valid 6-digit authenticator code is required').isString().trim()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const result = await mfaService.confirmTotpEnrollment(req.user._id, req.body.code, { req, isReplacement: true });
    return res.json({ success: true, ...result, message: 'Authenticator app replaced successfully.' });
  } catch (error) {
    console.error('MFA replace confirm error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not confirm new authenticator' });
  }
});

/**
 * @route   POST /api/mfa/disable
 * @desc    Disable MFA after strong reauthentication (blocked for admin accounts)
 * @access  Private
 */
router.post('/disable', protect, mfaEnrollLimiter, async (req, res) => {
  try {
    const { code, recoveryCode, password } = req.body || {};
    await mfaService.disableMfa(req.user._id, {
      totpCode: code,
      recoveryCode,
      password,
      req
    });
    res.clearCookie(mfaService.TRUSTED_DEVICE_COOKIE, { path: '/' });
    const user = await User.findById(req.user._id);
    return res.json({
      success: true,
      disabled: true,
      user: typeof user.getPrivateProfile === 'function' ? user.getPrivateProfile() : user.getPublicProfile(),
      message: 'Two-factor authentication has been disabled.'
    });
  } catch (error) {
    console.error('MFA disable error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not disable MFA' });
  }
});

/**
 * @route   POST /api/mfa/recovery-codes/regenerate
 * @desc    Invalidate previous recovery codes and issue 10 fresh codes (requires current TOTP)
 * @access  Private
 */
router.post('/recovery-codes/regenerate', protect, mfaEnrollLimiter, [
  body('code', 'Current 6-digit authenticator code is required').isString().trim()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const result = await mfaService.regenerateRecoveryCodes(req.user._id, {
      totpCode: req.body.code,
      password: req.body.password,
      req
    });
    return res.json({ success: true, ...result, message: 'New recovery codes generated. Previous codes are now invalid.' });
  } catch (error) {
    console.error('Regenerate recovery codes error:', error.message);
    return res.status(error.status || 500).json({ message: error.message || 'Could not regenerate recovery codes' });
  }
});

/**
 * @route   GET /api/mfa/trusted-devices
 * @access  Private
 */
router.get('/trusted-devices', protect, async (req, res) => {
  try {
    const currentToken = req.cookies?.[mfaService.TRUSTED_DEVICE_COOKIE] || null;
    const devices = await mfaService.listTrustedDevices(req.user._id, currentToken);
    return res.json({ success: true, devices });
  } catch (error) {
    return res.status(500).json({ message: 'Could not load trusted devices' });
  }
});

/**
 * @route   DELETE /api/mfa/trusted-devices/:deviceId
 * @access  Private
 */
router.delete('/trusted-devices/:deviceId', protect, async (req, res) => {
  try {
    const revoked = await mfaService.revokeTrustedDevice(req.user._id, req.params.deviceId);
    if (!revoked) return res.status(404).json({ message: 'Trusted device not found' });
    return res.json({ success: true, message: 'Trusted device revoked' });
  } catch (error) {
    return res.status(500).json({ message: 'Could not revoke trusted device' });
  }
});

/**
 * @route   DELETE /api/mfa/trusted-devices
 * @access  Private
 */
router.delete('/trusted-devices', protect, async (req, res) => {
  try {
    const count = await mfaService.revokeAllTrustedDevices(req.user._id, { reason: 'user_revoke_all', context: mfaService.getReqContext(req) });
    res.clearCookie(mfaService.TRUSTED_DEVICE_COOKIE, { path: '/' });
    return res.json({ success: true, revokedCount: count, message: 'All trusted devices revoked' });
  } catch (error) {
    return res.status(500).json({ message: 'Could not revoke trusted devices' });
  }
});

/**
 * @route   GET /api/mfa/sessions
 * @access  Private
 */
router.get('/sessions', protect, async (req, res) => {
  try {
    const sessions = await mfaService.listUserSessions(req.user._id, req.sessionId);
    return res.json({ success: true, sessions });
  } catch (error) {
    return res.status(500).json({ message: 'Could not load active sessions' });
  }
});

/**
 * @route   DELETE /api/mfa/sessions/:sessionId
 * @access  Private
 */
router.delete('/sessions/:sessionId', protect, async (req, res) => {
  try {
    const revoked = await mfaService.revokeSessionById(req.user._id, req.params.sessionId);
    if (!revoked) return res.status(404).json({ message: 'Session not found' });
    return res.json({ success: true, message: 'Session revoked' });
  } catch (error) {
    return res.status(500).json({ message: 'Could not revoke session' });
  }
});

/**
 * @route   POST /api/mfa/sessions/revoke-all
 * @access  Private
 */
router.post('/sessions/revoke-all', protect, async (req, res) => {
  try {
    const result = await mfaService.revokeAllSessions(req.user._id, {
      reason: 'user_sign_out_all',
      context: mfaService.getReqContext(req),
      alsoRevokeTrustedDevices: Boolean(req.body?.includeTrustedDevices)
    });
    const opts = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'
    };
    res.clearCookie('token', opts);
    if (req.body?.includeTrustedDevices) {
      res.clearCookie(mfaService.TRUSTED_DEVICE_COOKIE, { path: '/' });
    }
    return res.json({ success: true, ...result, message: 'Signed out from all devices.' });
  } catch (error) {
    return res.status(500).json({ message: 'Could not sign out from all devices' });
  }
});

/**
 * @route   GET /api/mfa/security-events
 * @access  Private
 */
router.get('/security-events', protect, async (req, res) => {
  try {
    const limit = Math.min(Math.max(1, parseInt(req.query.limit, 10) || 25), 100);
    const events = await SecurityEvent.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('eventType severity description ipPrefix deviceLabel metadata createdAt');
    return res.json({ success: true, events });
  } catch (error) {
    return res.status(500).json({ message: 'Could not load security activity' });
  }
});

module.exports = router;
