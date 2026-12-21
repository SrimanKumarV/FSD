const http = require('http');
const { EventEmitter } = require('events');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { io: ioClient } = require('../../frontend/node_modules/socket.io-client');

const { app } = require('../server');
const socketHandler = require('../socket/socketHandler');
const { createCoordinationManager } = require('../utils/coordinationRedis');
const { connect, closeDatabase, clearDatabase } = require('./setup');
const User = require('../models/User');
const CallRecord = require('../models/CallRecord');
const Message = require('../models/Message');

function createSharedRedisBroker({ simulateNoPerm = false } = {}) {
  const kv = new Map();
  const hashes = new Map();
  const exactSubs = new Map();
  const patternSubs = new Map();
  const state = { simulateNoPerm };

  function makeClient() {
    const emitter = new EventEmitter();
    emitter.isOpen = true;
    emitter.isReady = true;

    emitter.connect = async () => {
      emitter.isOpen = true;
      emitter.isReady = true;
      emitter.emit('connect');
      emitter.emit('ready');
    };
    emitter.quit = async () => {
      emitter.isOpen = false;
      emitter.isReady = false;
      emitter.emit('end');
    };
    emitter.duplicate = () => makeClient();
    emitter.ping = async () => {
      if (!emitter.isReady) throw new Error('Redis disconnected');
      return 'PONG';
    };

    emitter.subscribe = async (channels, cb, returnBuffers = false) => {
      const list = Array.isArray(channels) ? channels : [channels];
      list.forEach((ch) => {
        if (!exactSubs.has(ch)) exactSubs.set(ch, new Set());
        exactSubs.get(ch).add({ cb, returnBuffers });
      });
    };
    emitter.unsubscribe = async (channels) => {
      const list = Array.isArray(channels) ? channels : [channels];
      list.forEach((ch) => exactSubs.delete(ch));
    };
    emitter.pSubscribe = async (pattern, cb, returnBuffers = false) => {
      const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : pattern;
      if (!patternSubs.has(prefix)) patternSubs.set(prefix, new Set());
      patternSubs.get(prefix).add({ cb, returnBuffers });
    };
    emitter.pUnsubscribe = async (pattern) => {
      const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : pattern;
      patternSubs.delete(prefix);
    };
    emitter.sSubscribe = async () => {};
    emitter.sendCommand = async (args) => {
      if (Array.isArray(args) && args[0] === 'PUBSUB' && args[1] === 'NUMSUB') {
        const ch = args[2];
        return [ch, exactSubs.get(ch)?.size || 0];
      }
      return 0;
    };
    emitter.publish = async (channel, message) => {
      const buf = Buffer.isBuffer(message) ? message : Buffer.from(String(message));
      const str = buf.toString('utf8');
      let count = 0;

      const subs = exactSubs.get(channel);
      if (subs) {
        subs.forEach(({ cb, returnBuffers }) => {
          cb(returnBuffers ? buf : str, returnBuffers ? Buffer.from(channel) : channel);
          count++;
        });
      }

      patternSubs.forEach((pSet, prefix) => {
        if (channel.startsWith(prefix)) {
          pSet.forEach(({ cb, returnBuffers }) => {
            cb(returnBuffers ? buf : str, returnBuffers ? Buffer.from(channel) : channel);
            count++;
          });
        }
      });

      return count;
    };

    emitter.hSet = async (key, field, value) => {
      if (state.simulateNoPerm) {
        throw new Error("NOPERM this user has no permissions to run the 'hset' command or its subcommand");
      }
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key).set(String(field), String(value));
      return 1;
    };
    emitter.hGet = async (key, field) => {
      const h = hashes.get(key);
      return h ? (h.get(String(field)) ?? null) : null;
    };
    emitter.hDel = async (key, field) => {
      if (state.simulateNoPerm) {
        throw new Error("NOPERM this user has no permissions to run the 'hdel' command or its subcommand");
      }
      if (!hashes.has(key)) return 0;
      return hashes.get(key).delete(String(field)) ? 1 : 0;
    };
    emitter.hGetAll = async (key) => {
      const h = hashes.get(key);
      if (!h) return {};
      const out = {};
      h.forEach((v, k) => { out[k] = v; });
      return out;
    };
    emitter.set = async (key, value, opts = {}) => {
      if (state.simulateNoPerm) {
        throw new Error("NOPERM this user has no permissions to run the 'set' command or its subcommand");
      }
      if (!emitter.isReady) throw new Error('Redis disconnected');
      const now = Date.now();
      const existing = kv.get(key);
      const alive = existing && (!existing.expiresAt || existing.expiresAt > now);
      if (opts.NX && alive) return null;
      kv.set(key, {
        value: String(value),
        expiresAt: opts.EX ? now + opts.EX * 1000 : null,
      });
      return 'OK';
    };
    emitter.get = async (key) => {
      const entry = kv.get(key);
      if (!entry) return null;
      if (entry.expiresAt && entry.expiresAt <= Date.now()) {
        kv.delete(key);
        return null;
      }
      return entry.value;
    };
    emitter.del = async (key) => {
      if (state.simulateNoPerm) {
        throw new Error("NOPERM this user has no permissions to run the 'del' command or its subcommand");
      }
      kv.delete(key);
      hashes.delete(key);
      return 1;
    };

    return emitter;
  }

  return { makeClient, state };
}

function makeToken(user) {
  return jwt.sign(
    { id: user._id.toString(), role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

async function bootThreeNodeCluster(broker) {
  const nodes = [];
  for (let i = 0; i < 3; i++) {
    const server = http.createServer();
    const io = new Server(server, { cors: { origin: '*' } });
    const coord = createCoordinationManager({
      url: 'redis://shared-coord:6379',
      injectedClient: broker.makeClient(),
      skipAutoConnect: true,
    });
    await coord.initSocketAdapter(io, createAdapter);
    socketHandler(io, { coordinationRedis: coord });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    nodes.push({ server, io, coord, port });
  }
  return nodes;
}

async function shutdownCluster(nodes, clients = []) {
  clients.forEach((c) => {
    try { c.disconnect(); } catch {}
  });
  for (const n of nodes) {
    await new Promise((resolve) => n.io.close(resolve));
    await n.coord.shutdown();
    if (n.server.listening) {
      await new Promise((resolve) => n.server.close(resolve));
    }
  }
}

describe('Production Calling & Multi-Instance Presence Hardening', () => {
  let savedJwtSecret;

  beforeAll(async () => {
    savedJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-12345678901234567890';
    await connect();
  }, 60000);

  afterEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    if (savedJwtSecret !== undefined) process.env.JWT_SECRET = savedJwtSecret;
    await closeDatabase();
  });

  test('routes 1:1 calls across 3 separate Socket.IO instances, enforces busy & duplicate callId guards, and returns structured offline errors', async () => {
    const alice = await User.create({ name: 'Alice Caller', email: 'alice.call@test.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });
    const bob = await User.create({ name: 'Bob Receiver', email: 'bob.call@test.com', password: 'Password1!', role: 'alumni', isVerified: true, isActive: true });
    const charlie = await User.create({ name: 'Charlie Offline', email: 'charlie.call@test.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });

    const broker = createSharedRedisBroker();
    const nodes = await bootThreeNodeCluster(broker);

    const clientAlice = ioClient(`http://127.0.0.1:${nodes[0].port}`, {
      auth: { token: makeToken(alice) },
      transports: ['websocket'],
    });
    const clientBob = ioClient(`http://127.0.0.1:${nodes[2].port}`, {
      auth: { token: makeToken(bob) },
      transports: ['websocket'],
    });

    try {
      await Promise.all([
        new Promise((resolve) => clientAlice.on('connect', resolve)),
        new Promise((resolve) => clientBob.on('connect', resolve)),
      ]);

      // Give presence registration a brief tick
      await new Promise((r) => setTimeout(r, 80));

      // 1. Offline recipient produces structured CALL_RECIPIENT_OFFLINE ACK + call:error
      const offlineAck = await new Promise((resolve) => {
        clientAlice.emit('call:request', {
          callId: 'call-offline-1',
          receiverId: charlie._id.toString(),
          callerName: alice.name,
          isVideo: true,
        }, resolve);
      });
      expect(offlineAck.ok).toBe(false);
      expect(offlineAck.code).toBe('CALL_RECIPIENT_OFFLINE');
      expect(offlineAck.reason).toBe('offline');

      // 2. Cross-instance 1:1 call from Node 0 (Alice) -> Node 2 (Bob) succeeds
      const bobIncomingPromise = new Promise((resolve) => {
        clientBob.once('call:incoming', resolve);
      });
      const onlineAck = await new Promise((resolve) => {
        clientAlice.emit('call:request', {
          callId: 'call-cross-1',
          receiverId: bob._id.toString(),
          callerName: alice.name,
          isVideo: true,
        }, resolve);
      });
      expect(onlineAck.ok).toBe(true);
      expect(['local-room', 'redis-fetch-sockets', 'shared-presence-registry']).toContain(onlineAck.resolutionMethod);

      const incomingPayload = await bobIncomingPromise;
      expect(incomingPayload.callId).toBe('call-cross-1');
      expect(incomingPayload.callerId).toBe(alice._id.toString());

      // 3. Duplicate callId is idempotently deduplicated without spawning a second call record
      const dupAck = await new Promise((resolve) => {
        clientAlice.emit('call:request', {
          callId: 'call-cross-1',
          receiverId: bob._id.toString(),
          callerName: alice.name,
          isVideo: true,
        }, resolve);
      });
      expect(dupAck.ok).toBe(true);
      expect(dupAck.deduplicated).toBe(true);
      expect(dupAck.status).toBe('ringing');

      // 4. Calling user who already has active call returns CALL_RECIPIENT_BUSY
      const busyAck = await new Promise((resolve) => {
        clientAlice.emit('call:request', {
          callId: 'call-busy-1',
          receiverId: bob._id.toString(),
          callerName: alice.name,
          isVideo: false,
        }, resolve);
      });
      expect(busyAck.ok).toBe(false);
      expect(busyAck.code).toBe('CALL_RECIPIENT_BUSY');
      expect(busyAck.reason).toBe('busy');

      // Telemetry check
      const stats = nodes[0].io._getCommunicationStats();
      expect(stats.callAttempts).toBe(4);
      expect(stats.callDelivered).toBe(1);
      expect(stats.callFailuresByCode.CALL_RECIPIENT_OFFLINE).toBe(1);
      expect(stats.callFailuresByCode.CALL_RECIPIENT_BUSY).toBe(1);
    } finally {
      await shutdownCluster(nodes, [clientAlice, clientBob]);
    }
  }, 20000);

  test('enforces block relationship with CALL_BLOCKED before call creation', async () => {
    const blocked = await User.create({ name: 'Blocked User', email: 'blocked.call@test.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });
    const blocker = await User.create({
      name: 'Blocker User',
      email: 'blocker.call@test.com',
      password: 'Password1!',
      role: 'student',
      isVerified: true,
      isActive: true,
      blockedUsers: [blocked._id],
    });

    const broker = createSharedRedisBroker();
    const nodes = await bootThreeNodeCluster(broker);

    const cBlocked = ioClient(`http://127.0.0.1:${nodes[0].port}`, {
      auth: { token: makeToken(blocked) },
      transports: ['websocket'],
    });
    const cBlocker = ioClient(`http://127.0.0.1:${nodes[1].port}`, {
      auth: { token: makeToken(blocker) },
      transports: ['websocket'],
    });

    try {
      await Promise.all([
        new Promise((r) => cBlocked.on('connect', r)),
        new Promise((r) => cBlocker.on('connect', r)),
      ]);
      const ack = await new Promise((resolve) => {
        cBlocked.emit('call:request', {
          callId: 'call-blocked-1',
          receiverId: blocker._id.toString(),
          callerName: blocked.name,
          isVideo: false,
        }, resolve);
      });
      expect(ack.ok).toBe(false);
      expect(ack.code).toBe('CALL_BLOCKED');

      const recordCount = await CallRecord.countDocuments({ callId: 'call-blocked-1' });
      expect(recordCount).toBe(0);
    } finally {
      await shutdownCluster(nodes, [cBlocked, cBlocker]);
    }
  }, 15000);

  test('multi-device presence aggregates status (online/away/in_call) and keeps user online until final session closes', async () => {
    const alice = await User.create({ name: 'Multi Device Alice', email: 'multi.alice@test.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });
    const observer = await User.create({ name: 'Observer Bob', email: 'obs.bob@test.com', password: 'Password1!', role: 'alumni', isVerified: true, isActive: true });

    const broker = createSharedRedisBroker();
    const nodes = await bootThreeNodeCluster(broker);

    const tab1 = ioClient(`http://127.0.0.1:${nodes[0].port}`, {
      auth: { token: makeToken(alice) },
      transports: ['websocket'],
    });
    const tab2 = ioClient(`http://127.0.0.1:${nodes[1].port}`, {
      auth: { token: makeToken(alice) },
      transports: ['websocket'],
    });
    const obsClient = ioClient(`http://127.0.0.1:${nodes[2].port}`, {
      auth: { token: makeToken(observer) },
      transports: ['websocket'],
    });

    try {
      await Promise.all([
        new Promise((r) => tab1.on('connect', r)),
        new Promise((r) => tab2.on('connect', r)),
        new Promise((r) => obsClient.on('connect', r)),
      ]);
      await new Promise((r) => setTimeout(r, 80));

      const events = [];
      obsClient.on('user:presence', (p) => events.push({ type: 'user:presence', ...p }));
      obsClient.on('user:offline', (p) => events.push({ type: 'user:offline', ...p }));

      // Tab 1 goes away, but Tab 2 is still active -> Alice stays online!
      tab1.emit('user:away');
      await new Promise((r) => setTimeout(r, 80));
      let presence = await nodes[2].coord.getUserPresence(alice._id.toString());
      expect(presence.status).toBe('online');
      expect(presence.activeSessions).toBe(2);

      // Disconnect Tab 2 -> only away Tab 1 remains -> status becomes 'away', NOT offline
      tab2.disconnect();
      await new Promise((r) => setTimeout(r, 120));
      presence = await nodes[2].coord.getUserPresence(alice._id.toString());
      expect(presence.status).toBe('away');
      expect(presence.activeSessions).toBe(1);
      expect(events.some((e) => e.type === 'user:offline' && e.userId === alice._id.toString())).toBe(false);

      // Disconnect final Tab 1 -> offline event emitted with lastSeen
      const offlinePromise = new Promise((resolve) => {
        const check = setInterval(() => {
          const found = events.find((e) => e.type === 'user:offline' && e.userId === alice._id.toString());
          if (found) {
            clearInterval(check);
            resolve(found);
          }
        }, 25);
      });
      tab1.disconnect();
      const offlineEv = await offlinePromise;
      expect(offlineEv.userId).toBe(alice._id.toString());
      expect(offlineEv.lastSeen).toBeTruthy();
    } finally {
      await shutdownCluster(nodes, [tab1, tab2, obsClient]);
    }
  }, 20000);

  test('detects Redis NOPERM read-only credentials, reports honest failing diagnostics, and degrades presence safely', async () => {
    const broker = createSharedRedisBroker({ simulateNoPerm: true });
    const coord = createCoordinationManager({
      url: 'redis://readonly-coord:6379',
      injectedClient: broker.makeClient(),
      skipAutoConnect: true,
    });
    const server = http.createServer();
    const io = new Server(server, { cors: { origin: '*' } });

    try {
      await coord.initSocketAdapter(io, createAdapter);
      await coord.verifyWriteCapability();
      const diag = await coord.getDiagnostics();
      expect(diag.writable).toBe(false);
      expect(diag.permissionDenied).toBe(true);
      expect(diag.status).toBe('failing');
      expect(diag.crossInstanceCoordinated).toBe(false);
      expect(diag.lastError).toMatch(/NOPERM/i);

      // Local fallback keeps active session visible even when Redis HSET is denied
      await coord.setActiveSession('u-local-1', 'sess-1', {
        userName: 'Local User',
        status: 'online',
      });
      const active = await coord.getActiveUsers();
      const localEntry = active.find((u) => u.userId === 'u-local-1');
      expect(localEntry).toBeDefined();
      expect(localEntry.status).toBe('online');
      const updatedDiag = await coord.getDiagnostics();
      expect(updatedDiag.presence.activeUsersCount).toBe(1);
    } finally {
      await new Promise((r) => io.close(r));
      await coord.shutdown();
    }
  });

  test('admin communication diagnostics endpoint enforces admin role and never leaks secrets', async () => {
    const student = await User.create({ name: 'Student User', email: 'student.diag@test.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });
    const adminUser = await User.create({ name: 'Admin User', email: 'admin.diag@test.com', password: 'Password1!', role: 'admin', isVerified: true, isActive: true });

    const forbiddenRes = await request(app)
      .get('/api/admin/communication-diagnostics')
      .set('Authorization', `Bearer ${makeToken(student)}`);
    expect(forbiddenRes.status).toBe(403);

    const okRes = await request(app)
      .get('/api/admin/communication-diagnostics')
      .set('Authorization', `Bearer ${makeToken(adminUser)}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.coordinationRedis).toBeDefined();
    expect(okRes.body.presence).toBeDefined();
    expect(okRes.body.webrtc).toBeDefined();
    expect(JSON.stringify(okRes.body)).not.toMatch(/TWILIO_API_SECRET|LIVEKIT_API_SECRET|rediss?:\/\//);
  });
});
