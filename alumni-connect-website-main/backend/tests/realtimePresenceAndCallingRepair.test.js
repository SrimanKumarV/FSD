const http = require('http');
const { EventEmitter } = require('events');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { io: ioClient } = require('../../frontend/node_modules/socket.io-client');

const { app } = require('../server');
const callsRouter = require('../routes/calls');
const socketHandler = require('../socket/socketHandler');
const { createCoordinationManager } = require('../utils/coordinationRedis');
const { connect, closeDatabase, clearDatabase } = require('./setup');
const User = require('../models/User');
const CallRecord = require('../models/CallRecord');
const Message = require('../models/Message');

function createSharedRedisBroker() {
  const kv = new Map();
  const hashes = new Map();
  const exactSubs = new Map();
  const patternSubs = new Map();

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
      if (!emitter.isReady) throw new Error('Redis disconnected');
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key).set(String(field), String(value));
      return 1;
    };
    emitter.hGet = async (key, field) => {
      if (!emitter.isReady) throw new Error('Redis disconnected');
      const h = hashes.get(key);
      return h ? (h.get(String(field)) ?? null) : null;
    };
    emitter.hDel = async (key, field) => {
      if (!emitter.isReady) throw new Error('Redis disconnected');
      if (!hashes.has(key)) return 0;
      return hashes.get(key).delete(String(field)) ? 1 : 0;
    };
    emitter.hGetAll = async (key) => {
      if (!emitter.isReady) throw new Error('Redis disconnected');
      const h = hashes.get(key);
      if (!h) return {};
      const out = {};
      h.forEach((v, k) => { out[k] = v; });
      return out;
    };
    emitter.set = async (key, value, opts = {}) => {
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
      kv.delete(key);
      hashes.delete(key);
      return 1;
    };
    return emitter;
  }

  return { makeClient, hashes, kv };
}

function makeToken(user) {
  return jwt.sign(
    { id: user._id.toString(), role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

async function bootCluster(broker, count = 2, handlerOpts = {}) {
  const nodes = [];
  for (let i = 0; i < count; i++) {
    const server = http.createServer();
    const io = new Server(server, { cors: { origin: '*' } });
    const rawClient = broker.makeClient();
    const coord = createCoordinationManager({
      url: 'redis://shared-coord:6379',
      injectedClient: rawClient,
      skipAutoConnect: true,
    });
    await coord.initSocketAdapter(io, createAdapter);
    socketHandler(io, { coordinationRedis: coord, ...handlerOpts });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    nodes.push({ server, io, coord, rawClient, port: server.address().port });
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

describe('Real-Time Presence & Calling System Repair Verification', () => {
  let savedJwtSecret;

  beforeAll(async () => {
    savedJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-12345678901234567890';
    await connect();
  }, 60000);

  afterEach(async () => {
    callsRouter.resetRuntimeCallDiagnostics();
    await clearDatabase();
  });

  afterAll(async () => {
    if (savedJwtSecret !== undefined) process.env.JWT_SECRET = savedJwtSecret;
    await closeDatabase();
  });

  test('handles user:heartbeat, re-registers evicted Redis sessions, and rejects ghost legacy entries without TTL', async () => {
    const alice = await User.create({ name: 'Alice HB', email: 'alice.hb@example.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });
    const broker = createSharedRedisBroker();
    const nodes = await bootCluster(broker, 2);

    const clientAlice = ioClient(`http://127.0.0.1:${nodes[0].port}`, {
      auth: { token: makeToken(alice) },
      transports: ['websocket'],
    });

    try {
      await new Promise((r) => clientAlice.on('connect', r));
      await new Promise((r) => setTimeout(r, 80));

      // Clear Redis hashes to simulate eviction/restart while socket stays connected
      broker.hashes.clear();
      expect(await nodes[1].coord.isUserActive(alice._id.toString())).toBe(false);

      // Inject a ghost legacy entry with NO expiresAtMs
      const ghostClient = broker.makeClient();
      await ghostClient.hSet('active_users', 'ghost-user-99', JSON.stringify({
        userId: 'ghost-user-99',
        userName: 'Ghost User',
        availability: 'online',
      }));
      const afterGhost = await nodes[1].coord.getActiveUsers();
      expect(afterGhost.some((u) => u.userId === 'ghost-user-99')).toBe(false);

      // Heartbeat re-registers Alice on Node 0 and makes her visible on Node 1
      clientAlice.emit('user:heartbeat', { away: true });
      await new Promise((r) => setTimeout(r, 100));

      const stats = nodes[0].io._getCommunicationStats();
      expect(stats.heartbeatsReceived).toBeGreaterThanOrEqual(1);

      const presenceOnNode2 = await nodes[1].coord.getUserPresence(alice._id.toString());
      expect(presenceOnNode2).not.toBeNull();
      expect(presenceOnNode2.status).toBe('away');
    } finally {
      await shutdownCluster(nodes, [clientAlice]);
    }
  }, 15000);

  test('flushes localSessions immediately back to Redis when coordination client emits ready after reconnect', async () => {
    const broker = createSharedRedisBroker();
    const nodes = await bootCluster(broker, 2);

    try {
      // Simulate transient Redis outage during user connect on Node 0
      nodes[0].rawClient.isReady = false;
      nodes[0].rawClient.emit('reconnecting');

      await nodes[0].coord.setActiveSession('reconnect-u1', 'sess-r1', {
        userName: 'Reconnect User',
        availability: 'online',
      });

      // Node 1 cannot see the user yet while Node 0's Redis was down
      expect(await nodes[1].coord.isUserActive('reconnect-u1')).toBe(false);

      // Redis recovers on Node 0
      nodes[0].rawClient.isReady = true;
      nodes[0].rawClient.emit('ready');
      await new Promise((r) => setTimeout(r, 80));

      // Now Node 1 sees the user immediately without waiting for the 25s interval
      const p = await nodes[1].coord.getUserPresence('reconnect-u1');
      expect(p).not.toBeNull();
      expect(p.status).toBe('online');
    } finally {
      await shutdownCluster(nodes, []);
    }
  }, 15000);

  test('enforces callerBusy, preserves away status across call:end, and triggers proactive ringing timeout', async () => {
    const alice = await User.create({ name: 'Alice Caller', email: 'alice.sig@example.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });
    const bob = await User.create({ name: 'Bob Callee', email: 'bob.sig@example.com', password: 'Password1!', role: 'alumni', isVerified: true, isActive: true });
    const charlie = await User.create({ name: 'Charlie Third', email: 'charlie.sig@example.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });

    const broker = createSharedRedisBroker();
    const nodes = await bootCluster(broker, 2, { ringTimeoutMs: 220 });

    const cAlice = ioClient(`http://127.0.0.1:${nodes[0].port}`, { auth: { token: makeToken(alice) }, transports: ['websocket'] });
    const cBob = ioClient(`http://127.0.0.1:${nodes[1].port}`, { auth: { token: makeToken(bob) }, transports: ['websocket'] });
    const cCharlie = ioClient(`http://127.0.0.1:${nodes[1].port}`, { auth: { token: makeToken(charlie) }, transports: ['websocket'] });

    try {
      await Promise.all([
        new Promise((r) => cAlice.on('connect', r)),
        new Promise((r) => cBob.on('connect', r)),
        new Promise((r) => cCharlie.on('connect', r)),
      ]);
      await new Promise((r) => setTimeout(r, 80));

      // Alice sets away before placing call
      cAlice.emit('user:away');
      await new Promise((r) => setTimeout(r, 60));

      const aliceTimeoutEnd = new Promise((r) => cAlice.once('call:ended', r));
      const bobTimeoutEnd = new Promise((r) => cBob.once('call:ended', r));

      const reqAck = await new Promise((resolve) => {
        cAlice.emit('call:request', {
          callId: 'call-timeout-1',
          receiverId: bob._id.toString(),
          callerName: alice.name,
          isVideo: false,
        }, resolve);
      });
      expect(reqAck.ok).toBe(true);

      // Caller attempts a second simultaneous outgoing call with different callId -> CALL_CALLER_BUSY
      const secondAck = await new Promise((resolve) => {
        cAlice.emit('call:request', {
          callId: 'call-caller-busy-2',
          receiverId: charlie._id.toString(),
          callerName: alice.name,
          isVideo: false,
        }, resolve);
      });
      expect(secondAck.ok).toBe(false);
      expect(secondAck.code).toBe('CALL_CALLER_BUSY');

      // Wait for proactive server-side ringing timeout (~220ms)
      const [evAlice, evBob] = await Promise.all([aliceTimeoutEnd, bobTimeoutEnd]);
      expect(evAlice.reason).toBe('missed');
      expect(evAlice.code).toBe('CALL_TIMEOUT');
      expect(evBob.reason).toBe('missed');

      const rec = await CallRecord.findOne({ callId: 'call-timeout-1' });
      expect(rec.status).toBe('missed');
      expect(rec.endReason).toBe('timeout');

      await new Promise((r) => setTimeout(r, 60));
      // Alice's previous 'away' availability must be restored rather than forced to 'online'
      const alicePresence = await nodes[1].coord.getUserPresence(alice._id.toString());
      expect(alicePresence.status).toBe('away');
    } finally {
      await shutdownCluster(nodes, [cAlice, cBob, cCharlie]);
    }
  }, 15000);

  test('rejects expired call:answer, blocks invalid call:connected transitions, and prevents duplicate call:end logs', async () => {
    const alice = await User.create({ name: 'Alice State', email: 'alice.state@example.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });
    const bob = await User.create({ name: 'Bob State', email: 'bob.state@example.com', password: 'Password1!', role: 'alumni', isVerified: true, isActive: true });

    const broker = createSharedRedisBroker();
    const nodes = await bootCluster(broker, 2);

    const cAlice = ioClient(`http://127.0.0.1:${nodes[0].port}`, { auth: { token: makeToken(alice) }, transports: ['websocket'] });
    const cBob = ioClient(`http://127.0.0.1:${nodes[1].port}`, { auth: { token: makeToken(bob) }, transports: ['websocket'] });

    try {
      await Promise.all([
        new Promise((r) => cAlice.on('connect', r)),
        new Promise((r) => cBob.on('connect', r)),
      ]);
      await new Promise((r) => setTimeout(r, 80));

      // 1. Expired call:answer returns CALL_EXPIRED and transitions record to missed
      await CallRecord.create({
        callId: 'call-exp-1',
        caller: alice._id,
        callee: bob._id,
        participants: [alice._id, bob._id],
        callType: 'audio',
        status: 'ringing',
        ringExpiresAt: new Date(Date.now() - 5000),
      });

      const bobErrPromise = new Promise((r) => cBob.once('call:error', r));
      cBob.emit('call:answer', { callId: 'call-exp-1', callerId: alice._id.toString() });
      const bobErr = await bobErrPromise;
      expect(bobErr.code).toBe('CALL_EXPIRED');
      const expRec = await CallRecord.findOne({ callId: 'call-exp-1' });
      expect(expRec.status).toBe('missed');

      // 2. call:connected must NOT resurrect a missed/ended record
      cAlice.emit('call:connected', { callId: 'call-exp-1' });
      await new Promise((r) => setTimeout(r, 80));
      const stillMissed = await CallRecord.findOne({ callId: 'call-exp-1' });
      expect(stillMissed.status).toBe('missed');

      // 3. Concurrent call:end from both peers creates strictly 1 call-log message
      const ack = await new Promise((resolve) => {
        cAlice.emit('call:request', {
          callId: 'call-dup-end-1',
          receiverId: bob._id.toString(),
          callerName: alice.name,
          isVideo: false,
        }, resolve);
      });
      expect(ack.ok).toBe(true);

      const acceptedPromise = new Promise((r) => cAlice.once('call:accepted', r));
      cBob.emit('call:answer', { callId: 'call-dup-end-1', callerId: alice._id.toString() });
      await acceptedPromise;

      cAlice.emit('call:connected', { callId: 'call-dup-end-1' });
      await new Promise((r) => setTimeout(r, 60));
      const connectedRec = await CallRecord.findOne({ callId: 'call-dup-end-1' });
      expect(connectedRec.status).toBe('connected');

      // Fire simultaneous call:end from both sides
      cAlice.emit('call:end', { callId: 'call-dup-end-1', targetId: bob._id.toString(), reason: 'ended' });
      cBob.emit('call:end', { callId: 'call-dup-end-1', targetId: alice._id.toString(), reason: 'ended' });
      await new Promise((r) => setTimeout(r, 120));

      const logs = await Message.find({ idempotencyKey: 'calllog_call-dup-end-1' });
      expect(logs.length).toBe(1);
    } finally {
      await shutdownCluster(nodes, [cAlice, cBob]);
    }
  }, 15000);

  test('records new audio/media failure telemetry events without exposing PII', async () => {
    const alice = await User.create({ name: 'Alice Tel', email: 'alice.tel@example.com', password: 'Password1!', role: 'student', isVerified: true, isActive: true });
    const token = makeToken(alice);

    for (const event of ['audio_autoplay_blocked', 'microphone_permission_denied', 'remote_audio_missing', 'call_connection_failed']) {
      const res = await request(app)
        .post('/api/calls/telemetry')
        .set('Authorization', `Bearer ${token}`)
        .send({ event });
      expect(res.status).toBe(202);
    }

    const readiness = callsRouter.getWebRtcReadiness();
    expect(readiness.telemetry.audioAutoplayBlocked).toBe(1);
    expect(readiness.telemetry.micPermissionDenied).toBe(1);
    expect(readiness.telemetry.remoteAudioMissing).toBe(1);
    expect(readiness.telemetry.callConnectionFailures).toBe(1);
  });
});
