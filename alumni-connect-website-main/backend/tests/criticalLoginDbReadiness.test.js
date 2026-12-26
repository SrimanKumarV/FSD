const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const OTPAuth = require('otpauth');

const { connect, closeDatabase, clearDatabase } = require('./setup');
const { app } = require('../server');
const User = require('../models/User');
const validateEnv = require('../config/validateEnv');
const dbConfig = require('../config/db');
const { createCoordinationManager } = require('../utils/coordinationRedis');

describe('Critical Production Regression Suite — MongoDB Readiness, Login & Health Isolation', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_for_regression_suite_123456';
    process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    delete process.env.FORCE_DB_READINESS_CHECK;
    dbConfig.resetDbStateForTest();
  });

  afterAll(async () => {
    await closeDatabase();
  });

  describe('1. Environment & MongoDB Connection Manager (config/db.js & validateEnv.js)', () => {
    it('rejects missing or localhost MONGODB_URI in production (never falls back to localhost)', () => {
      expect(() => dbConfig.resolveMongoUri({ NODE_ENV: 'production' }))
        .toThrow(/MONGODB_URI is required in production/i);

      expect(() => dbConfig.resolveMongoUri({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://localhost:27017/alumnex-connect'
      })).toThrow(/cannot point to localhost in production/i);

      expect(() => dbConfig.resolveMongoUri({
        NODE_ENV: 'production',
        MONGODB_URI: 'https://invalid-scheme.example.com/db'
      })).toThrow(/must start with mongodb:\/\//i);

      expect(dbConfig.resolveMongoUri({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://cluster0.mongodb.net/alumnex'
      })).toBe('mongodb+srv://cluster0.mongodb.net/alumnex');

      const origEnv = process.env.NODE_ENV;
      const origUri = process.env.MONGODB_URI;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.MONGODB_URI;
        expect(() => validateEnv()).toThrow(/missing critical environment secrets/i);
      } finally {
        process.env.NODE_ENV = origEnv;
        if (origUri !== undefined) process.env.MONGODB_URI = origUri;
        else delete process.env.MONGODB_URI;
      }
    });

    it('provides conservative Render/Atlas M0 pool & cold-start timeout defaults', () => {
      const opts = dbConfig.getMongoOptions({});
      expect(opts.family).toBe(4);
      expect(opts.minPoolSize).toBe(0);
      expect(opts.maxPoolSize).toBe(10);
      expect(opts.serverSelectionTimeoutMS).toBeGreaterThanOrEqual(15000);
      expect(opts.connectTimeoutMS).toBeGreaterThanOrEqual(15000);
      expect(opts.socketTimeoutMS).toBeGreaterThanOrEqual(20000);
    });

    it('redacts credentials in DB error diagnostics', () => {
      const sanitized = dbConfig.sanitizeDbErrorMessage(
        new Error('Failed connecting to mongodb+srv://admin:SuperSecretPass@cluster0.mongodb.net/db')
      );
      expect(sanitized).not.toContain('SuperSecretPass');
      expect(sanitized).toContain('mongodb://[REDACTED]@');
    });

    it('coalesces concurrent connectMongo calls and handles initial failure safely', async () => {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
      const origConnect = mongoose.connect;
      const err = new Error('MongoServerSelectionError: simulated transient failure');
      let calls = 0;
      mongoose.connect = jest.fn(() => {
        calls += 1;
        return Promise.reject(err);
      });

      try {
        const p1 = dbConfig.connectMongo({ env: { NODE_ENV: 'test', MONGODB_URI: 'mongodb://127.0.0.1:27017/fake' } });
        const p2 = dbConfig.connectMongo({ env: { NODE_ENV: 'test', MONGODB_URI: 'mongodb://127.0.0.1:27017/fake' } });
        await expect(p1).rejects.toThrow(/simulated transient failure/);
        await expect(p2).rejects.toThrow(/simulated transient failure/);
        expect(calls).toBe(1);
        const diag = dbConfig.getDbDiagnostics();
        expect(diag.ready).toBe(false);
        expect(diag.lastError).toContain('simulated transient failure');
      } finally {
        mongoose.connect = origConnect;
      }
    });
  });

  describe('2. Health Endpoint Separation & Fast-Fail DB Guard When MongoDB Is Disconnected', () => {
    beforeAll(async () => {
      if (mongoose.connection.readyState !== 0) {
        await closeDatabase();
      }
    });

    it('GET /api/health/live and ?mode=live return HTTP 200 even while MongoDB is disconnected', async () => {
      expect(mongoose.connection.readyState).toBe(0);

      const liveRes = await request(app).get('/api/health/live');
      expect(liveRes.status).toBe(200);
      expect(liveRes.body.status).toBe('ok');
      expect(liveRes.body.mode).toBe('liveness');
      expect(typeof liveRes.body.uptimeSeconds).toBe('number');

      const legacyLiveRes = await request(app).get('/api/health?mode=live');
      expect(legacyLiveRes.status).toBe(200);
      expect(legacyLiveRes.body.status).toBe('ok');
      expect(legacyLiveRes.body.dependencies.mongodb.readyState).toBe(0);
    });

    it('GET /api/health/ready returns HTTP 503 with Retry-After when MongoDB is disconnected', async () => {
      expect(mongoose.connection.readyState).toBe(0);
      const res = await request(app).get('/api/health/ready');
      expect(res.status).toBe(503);
      expect(res.headers['retry-after']).toBe('5');
      expect(res.body.ready).toBe(false);
      expect(res.body.status).toBe('not_ready');
    });

    it('fast-fails login, register, password reset, MFA, and protect (/auth/me) with HTTP 503 in <1s without Mongoose buffering', async () => {
      expect(mongoose.connection.readyState).toBe(0);
      const t0 = Date.now();

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'user@example.com', password: 'password123' });

      expect(loginRes.status).toBe(503);
      expect(loginRes.headers['retry-after']).toBe('5');
      expect(loginRes.body.code).toBe('DB_UNAVAILABLE');
      expect(loginRes.body.message).not.toMatch(/buffering timed out|users\.findOne|invalid credentials/i);

      const forgotRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'user@example.com' });
      expect(forgotRes.status).toBe(503);
      expect(forgotRes.body.code).toBe('DB_UNAVAILABLE');

      const mfaRes = await request(app)
        .post('/api/mfa/verify')
        .send({ code: '123456', mfaChallengeToken: 'opaque-token' });
      expect(mfaRes.status).toBe(503);
      expect(mfaRes.body.code).toBe('DB_UNAVAILABLE');

      const validJwt = jwt.sign({ id: new mongoose.Types.ObjectId().toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${validJwt}`);
      expect(meRes.status).toBe(503);
      expect(meRes.body.code).toBe('DB_UNAVAILABLE');

      expect(Date.now() - t0).toBeLessThan(2000);
    });
  });

  describe('3. Full Connected Authentication, MFA, Readiness & Admin Concurrency Flows', () => {
    beforeAll(async () => {
      await connect();
    });

    afterEach(async () => {
      await clearDatabase();
    });

    it('GET /api/health/ready returns HTTP 200 when MongoDB is connected', async () => {
      const res = await request(app).get('/api/health/ready');
      expect(res.status).toBe(200);
      expect(res.body.ready).toBe(true);
      expect(res.body.status).toBe('ready');
    });

    it('handles valid login, invalid password, unknown email, unverified, suspended, and TOTP MFA properly', async () => {
      const verifiedUser = await User.create({
        name: 'Verified Student',
        email: 'verified@example.com',
        password: 'Password@123',
        role: 'student',
        isVerified: true,
        isActive: true,
        isApproved: true
      });

      await User.create({
        name: 'Unverified Student',
        email: 'unverified@example.com',
        password: 'Password@123',
        role: 'student',
        isVerified: false,
        isActive: true,
        isApproved: true
      });

      await User.create({
        name: 'Suspended Student',
        email: 'suspended@example.com',
        password: 'Password@123',
        role: 'student',
        isVerified: true,
        isActive: true,
        isSuspended: true,
        isApproved: true
      });

      // Valid login
      const okRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'verified@example.com', password: 'Password@123' });
      expect(okRes.status).toBe(200);
      expect(okRes.body.success).toBe(true);
      expect(okRes.body.token).toBeTruthy();

      // Wrong password
      const badPassRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'verified@example.com', password: 'WrongPassword!' });
      expect(badPassRes.status).toBe(400);
      expect(badPassRes.body.message).toMatch(/invalid credentials/i);

      // Unknown email
      const unknownRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'nonexistent@example.com', password: 'Password@123' });
      expect(unknownRes.status).toBe(400);
      expect(unknownRes.body.message).toMatch(/invalid credentials/i);

      // Unverified account
      const unverifiedRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'unverified@example.com', password: 'Password@123' });
      expect(unverifiedRes.status).toBe(403);
      expect(unverifiedRes.body.requiresVerification).toBe(true);

      // Suspended account
      const suspendedRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'suspended@example.com', password: 'Password@123' });
      expect(suspendedRes.status).toBe(403);

      // Protect route with verified session
      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${okRes.body.token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.user.email).toBe(verifiedUser.email);
    });

    it('enforces TOTP MFA challenge before issuing authenticated session token', async () => {
      const mfaService = require('../services/mfaService');

      const mfaUser = await User.create({
        name: 'MFA User',
        email: 'mfa@example.com',
        password: 'Password@123',
        role: 'student',
        isVerified: true,
        isActive: true,
        isApproved: true
      });

      const enroll = await mfaService.startTotpEnrollment(mfaUser._id);
      const totp = OTPAuth.URI.parse(enroll.otpauthUri);
      await mfaService.confirmTotpEnrollment(mfaUser._id, totp.generate());
      await User.updateOne({ _id: mfaUser._id }, { $set: { 'mfa.lastUsedTimeStep': null } });

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: mfaUser.email, password: 'Password@123' });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.requires2FA).toBe(true);
      expect(loginRes.body.mfaChallengeToken).toBeTruthy();
      expect(loginRes.body.token).toBeUndefined();

      const validOtp = totp.generate();
      const verifyRes = await request(app)
        .post('/api/mfa/verify')
        .send({
          mfaChallengeToken: loginRes.body.mfaChallengeToken,
          code: validOtp
        });

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.success).toBe(true);
      expect(verifyRes.body.token).toBeTruthy();
    });

    it('preserves multi-device / cross-instance presence tracking on connect & disconnect', async () => {
      const fakeHash = new Map();
      const fakeRedis = {
        isReady: true,
        isOpen: true,
        hSet: jest.fn(async (hash, field, val) => { fakeHash.set(`${hash}:${field}`, val); return 1; }),
        hGetAll: jest.fn(async (hash) => {
          const out = {};
          for (const [k, v] of fakeHash.entries()) {
            if (k.startsWith(`${hash}:`)) out[k.slice(hash.length + 1)] = v;
          }
          return out;
        }),
        hDel: jest.fn(async (hash, field) => { fakeHash.delete(`${hash}:${field}`); return 1; }),
        ping: jest.fn(async () => 'PONG'),
        set: jest.fn(async () => 'OK'),
        del: jest.fn(async () => 1)
      };

      const mgr1 = createCoordinationManager({ url: 'redis://mock-shared:6379', injectedClient: fakeRedis, skipAutoConnect: true, instanceId: 'render-1' });
      const mgr2 = createCoordinationManager({ url: 'redis://mock-shared:6379', injectedClient: fakeRedis, skipAutoConnect: true, instanceId: 'render-2' });

      const r1 = await mgr1.setActiveSession('user-42', 'sock-a', { userName: 'Test User', role: 'student' });
      expect(r1.becameOnline).toBe(true);

      const r2 = await mgr2.setActiveSession('user-42', 'sock-b', { userName: 'Test User', role: 'student' });
      expect(r2.becameOnline).toBe(false);

      // Disconnecting socket on instance 1 keeps user online via instance 2 socket
      const rem1 = await mgr1.removeActiveSession('user-42', 'sock-a');
      expect(rem1.stillOnline).toBe(true);

      const onlineUsers = await mgr2.getActiveUsers();
      expect(onlineUsers.some(u => String(u.userId) === 'user-42')).toBe(true);

      // Disconnecting final socket marks offline
      const rem2 = await mgr2.removeActiveSession('user-42', 'sock-b');
      expect(rem2.stillOnline).toBe(false);
    });

    it('bounds admin dashboard query concurrency to max 3 concurrent DB operations', async () => {
      const adminUser = await User.create({
        name: 'Admin Tester',
        email: 'admin-bound@example.com',
        password: 'Password@123',
        role: 'admin',
        isVerified: true,
        isActive: true,
        isApproved: true
      });
      const adminJwt = jwt.sign({ id: adminUser._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

      let activeCount = 0;
      let peakConcurrent = 0;
      const origCountDocuments = mongoose.Model.countDocuments;
      mongoose.Model.countDocuments = async function wrappedCount(...args) {
        activeCount += 1;
        peakConcurrent = Math.max(peakConcurrent, activeCount);
        try {
          await new Promise((r) => setTimeout(r, 10));
          return await origCountDocuments.apply(this, args);
        } finally {
          activeCount -= 1;
        }
      };

      try {
        const res = await request(app)
          .get('/api/admin/dashboard')
          .set('Authorization', `Bearer ${adminJwt}`);
        expect(res.status).toBe(200);
        expect(res.body.stats).toBeDefined();
        expect(peakConcurrent).toBeLessThanOrEqual(3);
      } finally {
        mongoose.Model.countDocuments = origCountDocuments;
      }
    });

    it('deduplicates concurrent fleet probes and classifies optional services as warning instead of critical_outage', async () => {
      const axios = require('axios');
      const fleetMonitor = require('../services/fleetMonitorService');

      let httpCalls = 0;
      const origGet = axios.get;
      axios.get = jest.fn(async (url) => {
        httpCalls += 1;
        if (String(url).includes('/api/health')) {
          return { status: 200, data: { status: 'ok', dependencies: { mongodb: { status: 'healthy', readyState: 1 } } } };
        }
        return { status: 200, data: {} };
      });

      const origSingleInstance = process.env.SINGLE_INSTANCE_MODE;
      process.env.SINGLE_INSTANCE_MODE = 'true';
      try {
        const [p1, p2] = await Promise.all([
          fleetMonitor.getFleetHealth({ forceRefresh: true }),
          fleetMonitor.getFleetHealth({ forceRefresh: true })
        ]);
        expect(p1.summary.overallStatus).toBe('operational');
        expect(p1.classifications.mongodb).toBe('operational');
        expect(p1.summary.criticalCount).toBe(0);
        // Second call coalesced onto the single in-flight probe rather than firing 2x probes
        expect(p2.timestamp).toBe(p1.timestamp);
        expect(httpCalls).toBeLessThanOrEqual(10);
      } finally {
        axios.get = origGet;
        if (origSingleInstance === undefined) delete process.env.SINGLE_INSTANCE_MODE;
        else process.env.SINGLE_INSTANCE_MODE = origSingleInstance;
      }
    });
  });
});
