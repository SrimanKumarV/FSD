const crypto = require('crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const OTPAuth = require('otpauth');

// Mock sendEmail so tests capture outgoing notifications without sending network mail
const sentEmails = [];
jest.mock('../utils/sendEmail', () => jest.fn(async (opts) => {
  sentEmails.push(opts);
  return { success: true, method: 'mock' };
}));

const db = require('./setup');
const User = require('../models/User');
const MfaChallenge = require('../models/MfaChallenge');
const TrustedDevice = require('../models/TrustedDevice');
const UserSession = require('../models/UserSession');
const SecurityEvent = require('../models/SecurityEvent');
const MfaRecoveryRequest = require('../models/MfaRecoveryRequest');
const mfaService = require('../services/mfaService');
const authService = require('../services/authService');
const { encryptMfaSecret, sha256Hex, sanitizeMetadata } = require('../utils/cryptoTokens');
const { app } = require('../server');

function generateValidCode(otpauthUri, timestampMs = Date.now()) {
  const totp = OTPAuth.URI.parse(otpauthUri);
  return totp.generate({ timestamp: timestampMs });
}

async function createVerifiedUser(overrides = {}) {
  const email = overrides.email || `user_${crypto.randomBytes(4).toString('hex')}@alumnex.com`;
  const user = new User({
    name: overrides.name || 'Test User',
    email,
    password: overrides.password || 'StrongPass#2026',
    role: overrides.role || 'student',
    isVerified: true,
    isApproved: true,
    isActive: true,
    college: 'Test University',
    country: 'India',
    ...overrides
  });
  await user.save();
  return user;
}

async function enrollTotpForTest(userId) {
  const enroll = await mfaService.startTotpEnrollment(userId);
  const confirm = await mfaService.confirmTotpEnrollment(userId, generateValidCode(enroll.otpauthUri));
  // Simulate advancing to the next 30-second window so tests can verify current code cleanly
  await User.updateOne({ _id: userId }, { $set: { 'mfa.lastUsedTimeStep': null } });
  return { enroll, confirm };
}

describe('MFA / TOTP / Recovery / Security System (End-to-End)', () => {
  const TEST_ENC_KEY = crypto.randomBytes(32).toString('hex');

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test_mfa_jwt_secret_at_least_32_characters_long_123';
    process.env.ENCRYPTION_KEY = TEST_ENC_KEY;
    process.env.MFA_VERIFY_RATE_LIMIT_MAX = '100';
    await db.connect();
  });

  afterAll(async () => {
    await db.closeDatabase();
  });

  beforeEach(async () => {
    sentEmails.length = 0;
    await db.clearDatabase();
  });

  describe('1. TOTP Enrollment & Secret Storage', () => {
    it('enrolls TOTP with QR code, encrypted secret, single-use recovery codes, and zero email secret leakage', async () => {
      const user = await createVerifiedUser();
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: user.email, password: 'StrongPass#2026' });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.token).toBeTruthy();

      // Start enrollment
      const startRes = await request(app)
        .post('/api/mfa/enroll/start')
        .set('Authorization', `Bearer ${loginRes.body.token}`);
      expect(startRes.status).toBe(200);
      expect(startRes.body.otpauthUri).toMatch(/^otpauth:\/\/totp\//);
      expect(startRes.body.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
      expect(startRes.body.manualEntryKey).toBeTruthy();

      // Stored pending secret must be AES-256-GCM 3-part ciphertext (never plaintext!)
      const rawPendingKey = startRes.body.manualEntryKey.replace(/\s+/g, '');
      const dbBefore = await User.findById(user._id).select('+mfa.pendingTotpSecretEncrypted');
      expect(dbBefore.mfa.pendingTotpSecretEncrypted.split(':')).toHaveLength(3);
      expect(dbBefore.mfa.pendingTotpSecretEncrypted).not.toContain(rawPendingKey);
      expect(dbBefore.mfa.enabled).toBe(false);

      // Invalid TOTP must fail and leave MFA disabled
      const badConfirm = await request(app)
        .post('/api/mfa/enroll/confirm')
        .set('Authorization', `Bearer ${loginRes.body.token}`)
        .send({ code: '000000' });
      expect(badConfirm.status).toBe(400);
      expect((await User.findById(user._id)).mfa.enabled).toBe(false);

      // Valid TOTP activates MFA and returns 10 recovery codes ONCE
      const validCode = generateValidCode(startRes.body.otpauthUri);
      const confirmRes = await request(app)
        .post('/api/mfa/enroll/confirm')
        .set('Authorization', `Bearer ${loginRes.body.token}`)
        .send({ code: validCode });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.enabled).toBe(true);
      expect(confirmRes.body.recoveryCodes).toHaveLength(10);

      // Duplicate enrollment must be rejected
      const dupRes = await request(app)
        .post('/api/mfa/enroll/start')
        .set('Authorization', `Bearer ${confirmRes.body.token}`);
      expect(dupRes.status).toBe(409);

      // Recovery codes must only be stored hashed in DB
      const dbAfter = await User.findById(user._id).select('+mfa.totpSecretEncrypted +mfa.recoveryCodes');
      expect(dbAfter.mfa.totpSecretEncrypted.split(':')).toHaveLength(3);
      expect(dbAfter.mfa.recoveryCodes).toHaveLength(10);
      const plainCode = confirmRes.body.recoveryCodes[0];
      expect(JSON.stringify(dbAfter.mfa.recoveryCodes)).not.toContain(plainCode);

      // Private/public profiles must NEVER leak secrets or hashes
      const priv = dbAfter.getPrivateProfile();
      expect(priv.mfa.totpSecretEncrypted).toBeUndefined();
      expect(priv.mfa.recoveryCodes).toBeUndefined();
      expect(priv.mfa.remainingRecoveryCodes).toBe(10);
      const pub = dbAfter.getPublicProfile();
      expect(pub.mfa).toBeUndefined();

      // Notification email must NOT contain TOTP secret, OTP, or recovery codes
      await new Promise((r) => setTimeout(r, 50));
      const mfaEmail = sentEmails.find((e) => /Enabled/i.test(e.subject));
      expect(mfaEmail).toBeTruthy();
      expect(mfaEmail.message).not.toContain(rawPendingKey);
      expect(mfaEmail.message).not.toContain(plainCode);
      expect(mfaEmail.message).not.toContain(validCode);
    });

    it('rejects expired pending MFA enrollment', async () => {
      const user = await createVerifiedUser();
      const enrollment = await mfaService.startTotpEnrollment(user._id);
      await User.updateOne(
        { _id: user._id },
        { $set: { 'mfa.pendingTotpExpiresAt': new Date(Date.now() - 60_000) } }
      );
      const code = generateValidCode(enrollment.otpauthUri);
      await expect(mfaService.confirmTotpEnrollment(user._id, code)).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('2. Login, Google/GitHub OAuth MFA Enforcement & Replay/Concurrency', () => {
    it('allows normal password login for existing users with MFA disabled', async () => {
      const user = await createVerifiedUser();
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: user.email, password: 'StrongPass#2026' });
      expect(res.status).toBe(200);
      expect(res.body.requires2FA).toBeUndefined();
      expect(res.body.token).toBeTruthy();
    });

    it('enforces MFA on password, Google OAuth, and GitHub OAuth logins (no bypass)', async () => {
      const user = await createVerifiedUser();
      await enrollTotpForTest(user._id);

      // Password login
      const pwRes = await request(app)
        .post('/api/auth/login')
        .send({ email: user.email, password: 'StrongPass#2026' });
      expect(pwRes.status).toBe(200);
      expect(pwRes.body.requires2FA).toBe(true);
      expect(pwRes.body.mfaChallengeToken).toBeTruthy();
      expect(pwRes.body.token).toBeUndefined();

      // Google OAuth login (mocked userinfo fetch)
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ email: user.email, name: user.name, email_verified: true, sub: 'g-1' })
      });
      const googleRes = await authService.processGoogleLogin('valid_google_access_token');
      expect(googleRes.requires2FA).toBe(true);
      expect(googleRes.mfaChallengeToken).toBeTruthy();
      expect(googleRes.token).toBeUndefined();

      // GitHub OAuth login
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'gh_tok' }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 42, login: 'octo', name: user.name }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ([{ email: user.email, primary: true }]) });
      const githubRes = await authService.processGithubLogin('gh_code', 'client_id');
      expect(githubRes.requires2FA).toBe(true);
      expect(githubRes.mfaChallengeToken).toBeTruthy();
      expect(githubRes.token).toBeUndefined();

      // Downgrade via legacy /api/auth/send-2fa must be blocked for TOTP accounts
      const legacyChallenge = jwt.sign(
        { userId: String(user._id), email: user.email, type: '2fa_pre_auth' },
        process.env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '10m' }
      );
      await expect(authService.send2FA(user.email, 'email', legacyChallenge)).rejects.toMatchObject({ status: 400 });
    });

    it('prevents TOTP replay attacks and concurrent verification across instances', async () => {
      const user = await createVerifiedUser();
      const { enroll } = await enrollTotpForTest(user._id);

      const ch1 = await mfaService.createChallenge({ userId: user._id, purpose: 'login', provider: 'password' });
      const ch2 = await mfaService.createChallenge({ userId: user._id, purpose: 'login', provider: 'password' });
      const nowCode = generateValidCode(enroll.otpauthUri);

      // Fire two concurrent verification attempts with the exact same TOTP code (Instance 1 vs Instance 2)
      const [r1, r2] = await Promise.all([
        request(app).post('/api/mfa/verify').send({ code: nowCode, mfaChallengeToken: ch1.rawToken }),
        request(app).post('/api/mfa/verify').send({ code: nowCode, mfaChallengeToken: ch2.rawToken })
      ]);

      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([200, 400]); // Exactly one wins!

      // Replaying the same challenge token (Instance 3) must fail
      const ch3 = await mfaService.createChallenge({ userId: user._id, purpose: 'login', provider: 'password' });
      const replayRes = await request(app)
        .post('/api/mfa/verify')
        .send({ code: nowCode, mfaChallengeToken: ch3.rawToken });
      expect(replayRes.status).toBe(400);
    });

    it('rejects expired MFA challenge and prevents restricted tokens from accessing /api/auth/me or /api/auth/refresh', async () => {
      const user = await createVerifiedUser();
      const expiredChallenge = await mfaService.createChallenge({
        userId: user._id,
        purpose: 'login',
        provider: 'password',
        ttlMs: -5000
      });
      const expRes = await request(app)
        .post('/api/mfa/verify')
        .send({ code: '123456', mfaChallengeToken: expiredChallenge.rawToken });
      expect(expRes.status).toBe(401);

      const restrictedJwt = jwt.sign(
        { id: String(user._id), type: '2fa_pre_auth' },
        process.env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '10m' }
      );
      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${restrictedJwt}`);
      expect(meRes.status).toBe(401);

      const refreshRes = await request(app)
        .post('/api/auth/refresh')
        .send({ token: restrictedJwt });
      expect(refreshRes.status).toBe(401);
    });

    it('locks account MFA after 5 consecutive failed TOTP attempts', async () => {
      const user = await createVerifiedUser();
      const { enroll } = await enrollTotpForTest(user._id);

      const ch = await mfaService.createChallenge({ userId: user._id, purpose: 'login', provider: 'password' });
      for (let i = 0; i < 4; i += 1) {
        const res = await request(app)
          .post('/api/mfa/verify')
          .send({ code: '000000', mfaChallengeToken: ch.rawToken });
        expect(res.status).toBe(400);
      }
      const fifth = await request(app)
        .post('/api/mfa/verify')
        .send({ code: '000000', mfaChallengeToken: ch.rawToken });
      expect([400, 429]).toContain(fifth.status);

      const lockedUser = await User.findById(user._id).select('+mfa.lockedUntil');
      expect(lockedUser.mfa.lockedUntil).toBeTruthy();
      expect(new Date(lockedUser.mfa.lockedUntil).getTime()).toBeGreaterThan(Date.now());
    });
  });

  describe('3. Recovery Codes, Password Reset Non-Bypass & Lost Authenticator Flow', () => {
    it('consumes recovery codes atomically and blocks concurrent reuse', async () => {
      const user = await createVerifiedUser();
      const { confirm } = await enrollTotpForTest(user._id);
      const code = confirm.recoveryCodes[0];

      const ch1 = await mfaService.createChallenge({ userId: user._id, purpose: 'login', provider: 'password' });
      const ch2 = await mfaService.createChallenge({ userId: user._id, purpose: 'login', provider: 'password' });

      const [r1, r2] = await Promise.all([
        request(app).post('/api/mfa/recovery-code').send({ recoveryCode: code, mfaChallengeToken: ch1.rawToken }),
        request(app).post('/api/mfa/recovery-code').send({ recoveryCode: code, mfaChallengeToken: ch2.rawToken })
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 400]);

      const winner = r1.status === 200 ? r1 : r2;
      expect(winner.body.remainingRecoveryCodes).toBe(9);
    });

    it('never disables MFA during password reset and revokes all prior sessions', async () => {
      const user = await createVerifiedUser();
      const { enroll } = await enrollTotpForTest(user._id);

      const { token: oldToken } = await authService.generateSessionToken(user, { authMethod: 'totp', mfaVerified: true });

      // Forgot password
      await authService.forgotPassword(user.email);
      const resetEmail = sentEmails.find((e) => /Password Reset/i.test(e.subject));
      const otpMatch = resetEmail.message.match(/<strong>(\d{6})<\/strong>/);
      expect(otpMatch).toBeTruthy();

      // Reset password
      const resetRes = await authService.resetPassword(user.email, otpMatch[1], 'NewStrongPass#2026', 'NewStrongPass#2026');
      expect(resetRes.mfaStillEnabled).toBe(true);

      // Old JWT must be rejected immediately
      const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${oldToken}`);
      expect(meRes.status).toBe(401);

      // New login with NEW password must STILL require MFA!
      const nextLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: user.email, password: 'NewStrongPass#2026' });
      expect(nextLogin.status).toBe(200);
      expect(nextLogin.body.requires2FA).toBe(true);
      expect(nextLogin.body.token).toBeUndefined();
    });

    it('requires manual admin approval for lost-authenticator recovery and blocks admin self-approval', async () => {
      const user = await createVerifiedUser();
      const adminUser = await createVerifiedUser({ role: 'admin', email: 'secadmin@alumnex.com' });

      const { enroll } = await enrollTotpForTest(user._id);

      // Non-enumerating initiation for unknown email
      const unknownRes = await request(app)
        .post('/api/mfa/recovery/initiate')
        .send({ email: 'nobody@alumnex.com' });
      expect(unknownRes.status).toBe(200);

      // Initiate for real user
      const initRes = await request(app)
        .post('/api/mfa/recovery/initiate')
        .send({ email: user.email, reason: 'Lost phone' });
      expect(initRes.status).toBe(200);
      expect(initRes.body.message).toBe(unknownRes.body.message);

      const recEmail = sentEmails.find((e) => /Verify Account Recovery/i.test(e.subject));
      const otp = recEmail.message.match(/(\d{6})<\/strong>/)[1];

      // Email verification alone must NOT disable MFA!
      const verifyRes = await request(app)
        .post('/api/mfa/recovery/verify-email')
        .send({ email: user.email, otp, additionalVerificationNote: 'Graduated 2024' });
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.status).toBe('pending_review');
      expect((await User.findById(user._id)).mfa.enabled).toBe(true);

      const reqDoc = await MfaRecoveryRequest.findOne({ userId: user._id });

      // Cannot self-approve
      await expect(mfaService.reviewRecoveryRequest({
        requestId: reqDoc._id,
        reviewerUser: user,
        decision: 'approve'
      })).rejects.toMatchObject({ status: 403 });

      // Admin approves
      const approveRes = await mfaService.reviewRecoveryRequest({
        requestId: reqDoc._id,
        reviewerUser: adminUser,
        decision: 'approve',
        reviewNote: 'Identity confirmed'
      });
      expect(approveRes.status).toBe('approved');

      const approvedEmail = sentEmails.find((e) => /Recovery Request Was Approved/i.test(e.subject));
      const tokenMatch = approvedEmail.message.match(/token=([^"&]+)/);
      const completionToken = decodeURIComponent(tokenMatch[1]);

      // Complete recovery resets MFA and revokes sessions
      const completeRes = await request(app)
        .post('/api/mfa/recovery/complete')
        .send({ token: completionToken });
      expect(completeRes.status).toBe(200);
      expect(completeRes.body.recovered).toBe(true);
      expect((await User.findById(user._id)).mfa.enabled).toBe(false);

      // Reusing completion token must fail
      const reuseRes = await request(app)
        .post('/api/mfa/recovery/complete')
        .send({ token: completionToken });
      expect(reuseRes.status).toBe(400);
    });
  });

  describe('4. Trusted Devices, Sessions, Admin Mandatory MFA & Prod Fail-Closed Crypto', () => {
    it('supports 30-day hashed trusted devices and individual session revocation', async () => {
      const user = await createVerifiedUser();
      const { enroll } = await enrollTotpForTest(user._id);

      const ch = await mfaService.createChallenge({ userId: user._id, purpose: 'login', provider: 'password' });
      const verifyRes = await request(app)
        .post('/api/mfa/verify')
        .send({ code: generateValidCode(enroll.otpauthUri), mfaChallengeToken: ch.rawToken, trustDevice: true });
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.trustedDeviceIssued).toBe(true);

      const rawDeviceCookie = verifyRes.headers['set-cookie']
        .find((c) => c.startsWith(`${mfaService.TRUSTED_DEVICE_COOKIE}=`))
        .split(';')[0]
        .split('=')[1];

      // Stored only as SHA-256 hash
      const storedDevice = await TrustedDevice.findOne({ userId: user._id });
      expect(storedDevice.tokenHash).toBe(sha256Hex(rawDeviceCookie));

      // Next login with trusted device cookie skips OTP
      const trustedLogin = await request(app)
        .post('/api/auth/login')
        .set('Cookie', `${mfaService.TRUSTED_DEVICE_COOKIE}=${rawDeviceCookie}`)
        .send({ email: user.email, password: 'StrongPass#2026' });
      expect(trustedLogin.status).toBe(200);
      expect(trustedLogin.body.trustedDeviceApplied).toBe(true);
      expect(trustedLogin.body.token).toBeTruthy();

      // Revoking all trusted devices restores MFA requirement immediately
      await mfaService.revokeAllTrustedDevices(user._id);
      const afterRevoke = await request(app)
        .post('/api/auth/login')
        .set('Cookie', `${mfaService.TRUSTED_DEVICE_COOKIE}=${rawDeviceCookie}`)
        .send({ email: user.email, password: 'StrongPass#2026' });
      expect(afterRevoke.body.requires2FA).toBe(true);

      // Individual session revocation invalidates that JWT
      const decoded = jwt.decode(trustedLogin.body.token);
      expect(decoded.sid).toBeTruthy();
      await mfaService.revokeSessionById(user._id, decoded.sid);
      const revokedMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${trustedLogin.body.token}`);
      expect(revokedMe.status).toBe(401);
    });

    it('enforces mandatory MFA for administrators and blocks disabling admin MFA', async () => {
      const adminUser = await createVerifiedUser({ role: 'admin', email: 'admin_mfa@alumnex.com' });

      // Admin without TOTP MUST receive requiresMfaSetup challenge (no session token!)
      const adminLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: adminUser.email, password: 'StrongPass#2026' });
      expect(adminLogin.status).toBe(200);
      expect(adminLogin.body.requires2FA).toBe(true);
      expect(adminLogin.body.requiresMfaSetup).toBe(true);
      expect(adminLogin.body.mfaChallengeToken).toBeTruthy();
      expect(adminLogin.body.token).toBeUndefined();

      // Admin completes mandatory setup
      const setupStart = await request(app)
        .post('/api/mfa/setup-required/start')
        .send({ mfaChallengeToken: adminLogin.body.mfaChallengeToken });
      expect(setupStart.status).toBe(200);

      const code = generateValidCode(setupStart.body.otpauthUri);
      const setupConfirm = await request(app)
        .post('/api/mfa/setup-required/confirm')
        .send({ mfaChallengeToken: adminLogin.body.mfaChallengeToken, code });
      expect(setupConfirm.status).toBe(200);
      expect(setupConfirm.body.token).toBeTruthy();
      expect(setupConfirm.body.recoveryCodes).toHaveLength(10);

      // Admin cannot disable own MFA
      const disableRes = await request(app)
        .post('/api/mfa/disable')
        .set('Authorization', `Bearer ${setupConfirm.body.token}`)
        .send({ password: 'StrongPass#2026', code });
      expect(disableRes.status).toBe(403);

      // Admin JWT explicitly marked mfa: false must be blocked by admin middleware
      const unverifiedAdminJwt = jwt.sign(
        { id: String(adminUser._id), sv: 0, mfa: false },
        process.env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '1h' }
      );
      const blockedAdmin = await request(app)
        .get('/api/admin/mfa/overview')
        .set('Authorization', `Bearer ${unverifiedAdminJwt}`);
      expect(blockedAdmin.status).toBe(403);
      expect(blockedAdmin.body.code).toBe('ADMIN_MFA_REQUIRED');
    });

    it('fails closed in production when ENCRYPTION_KEY is missing and redacts sensitive audit metadata', () => {
      const prevEnv = process.env.NODE_ENV;
      const prevKey = process.env.ENCRYPTION_KEY;
      const prevCalKey = process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.ENCRYPTION_KEY;
        delete process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY;
        expect(() => encryptMfaSecret('JBSWY3DPEHPK3PXP')).toThrow(/ENCRYPTION_KEY/);
      } finally {
        process.env.NODE_ENV = prevEnv;
        process.env.ENCRYPTION_KEY = prevKey;
        if (prevCalKey !== undefined) process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY = prevCalKey;
      }

      const cleaned = sanitizeMetadata({
        reason: 'test',
        otp: '123456',
        secret: 'JBSWY3DPEHPK3PXP',
        recoveryCode: 'ABCD-EFGH-JKLM',
        password: 'leak',
        attemptsRemaining: 3
      });
      expect(cleaned).toEqual({ reason: 'test', attemptsRemaining: 3 });
    });
  });
});
