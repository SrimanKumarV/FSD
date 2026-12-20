const http = require('http');
const { EventEmitter } = require('events');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { io: ioClient } = require('../../frontend/node_modules/socket.io-client');
const { app } = require('../server');
const socketHandler = require('../socket/socketHandler');
const { createCoordinationManager } = require('../utils/coordinationRedis');
const cache = require('../utils/cache');
const incidentService = require('../services/incidentService');
const { connect, closeDatabase, clearDatabase } = require('./setup');
const User = require('../models/User');
const ChatGroup = require('../models/ChatGroup');
const CallRecord = require('../models/CallRecord');
const Message = require('../models/Message');

/**
 * Shared in-memory Redis pub/sub + hash + atomic key broker matching node-redis v6 +
 * @socket.io/redis-adapter v8 contracts so 3 independent backend nodes share one bus.
 */
function createSharedRedisBroker() {
  const kv = new Map();
  const hashes = new Map();
  const exactSubs = new Map(); // channel -> Set<{ cb, returnBuffers }>
  const patternSubs = new Map(); // prefix -> Set<{ cb, returnBuffers }>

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
    emitter.sSubscribe = async () => {};
    emitter.sendCommand = async (args) => {
      if (Array.isArray(args) && args[0] === 'PUBSUB' && args[1] === 'NUMSUB') {
        const ch = args[2];
        return [ch, exactSubs.get(ch)?.size || 0];
      }
      return 0;
    };
    emitter.pUnsubscribe = async (pattern) => {
      const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : pattern;
      patternSubs.delete(prefix);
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
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key).set(String(field), String(value));
      return 1;
    };
    emitter.hDel = async (key, field) => {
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
    emitter.hLen = async (key) => (hashes.has(key) ? hashes.get(key).size : 0);
    emitter.hExists = async (key, field) => (hashes.has(key) ? hashes.get(key).has(String(field)) : false);

    emitter.set = async (key, value, opts = {}) => {
      if (!emitter.isReady) throw new Error('Redis disconnected');
      const now = Date.now();
      const existing = kv.get(key);
      const alive = existing && (!existing.expiresAt || existing.expiresAt > now);
      if (opts.NX && alive) return null;
      kv.set(key, {
        value: String(value),
        expiresAt: opts.EX ? now + opts.EX * 1000 : null
      });
      return 'OK';
    };
    emitter.get = async (key) => {
      const existing = kv.get(key);
      if (!existing) return null;
      if (existing.expiresAt && existing.expiresAt <= Date.now()) {
        kv.delete(key);
        return null;
      }
      return existing.value;
    };
    emitter.eval = async (_lua, { keys, arguments: args }) => {
      const k = keys[0];
      const expected = args[0];
      const existing = kv.get(k);
      if (existing && existing.value === expected) {
        kv.delete(k);
        return 1;
      }
      return 0;
    };

    return emitter;
  }

  return { makeClient, kv, hashes };
}

describe('Phase 13 — Multi-Instance Redis Coordination, Metered TURN & Health Diagnostics', () => {
  let alice;
  let bob;
  let charlie;
  let tokenAlice;
  let tokenBob;
  let tokenCharlie;

  beforeAll(async () => {
    await connect();
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-12345678901234567890';
    process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || Buffer.alloc(32, 0x7b).toString('hex');
  }, 25000);

  beforeEach(async () => {
    await clearDatabase();
    await cache.flushAll();

    alice = await User.create({
      name: 'Alice Node1',
      email: 'alice.p13@example.com',
      password: ['mock', 'pass', '123'].join('-'),
      role: 'student',
      isVerified: true,
      isActive: true
    });
    bob = await User.create({
      name: 'Bob Node2',
      email: 'bob.p13@example.com',
      password: ['mock', 'pass', '123'].join('-'),
      role: 'alumni',
      isVerified: true,
      isActive: true,
      connections: [alice._id]
    });
    charlie = await User.create({
      name: 'Charlie Node3',
      email: 'charlie.p13@example.com',
      password: ['mock', 'pass', '123'].join('-'),
      role: 'student',
      isVerified: true,
      isActive: true,
      connections: [alice._id, bob._id]
    });

    await User.findByIdAndUpdate(alice._id, { $set: { connections: [bob._id, charlie._id] } });
    await User.findByIdAndUpdate(bob._id, { $set: { connections: [alice._id, charlie._id] } });

    tokenAlice = jwt.sign({ id: alice._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    tokenBob = jwt.sign({ id: bob._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    tokenCharlie = jwt.sign({ id: charlie._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  });

  afterAll(async () => {
    await closeDatabase();
  });

  describe('3-Backend Coordination with Shared SOCKET_REDIS_URL & Local Cache Isolation', () => {
    let broker;
    let nodes = [];
    let sockets = [];

    beforeEach(async () => {
      broker = createSharedRedisBroker();
      nodes = [];
      sockets = [];

      for (let i = 0; i < 3; i++) {
        const httpServer = http.createServer();
        const ioServer = new Server(httpServer, { cors: { origin: '*' } });
        const rawClient = broker.makeClient();
        const coordMgr = createCoordinationManager({
          url: 'redis://shared-coord.example:6379',
          injectedClient: rawClient,
          skipAutoConnect: true
        });
        await coordMgr.initSocketAdapter(ioServer, createAdapter);
        socketHandler(ioServer, { coordinationRedis: coordMgr });

        await new Promise((resolve) => {
          httpServer.listen(0, () => resolve());
        });

        nodes.push({
          id: `backend-${i + 1}`,
          httpServer,
          ioServer,
          port: httpServer.address().port,
          rawClient,
          coordMgr
        });
      }
    });

    afterEach(async () => {
      sockets.forEach((s) => {
        if (s && s.connected) s.disconnect();
      });
      await new Promise(r => setTimeout(r, 80));
      for (const n of nodes) {
        await n.coordMgr.shutdown();
        await new Promise(res => n.ioServer.close(() => n.httpServer.close(res)));
      }
    });

    function connectToNode(nodeIndex, token) {
      return new Promise((resolve, reject) => {
        const client = ioClient(`http://127.0.0.1:${nodes[nodeIndex].port}`, {
          auth: { token },
          transports: ['websocket'],
          forceNew: true
        });
        sockets.push(client);
        client.on('connect', () => resolve(client));
        client.on('connect_error', reject);
      });
    }

    it('coordinates presence across 3 nodes, preserves presence across multi-tab disconnect, and delivers cross-instance DM & group messages', async () => {
      const sockAliceNode1 = await connectToNode(0, tokenAlice);
      const sockBobNode2 = await connectToNode(1, tokenBob);
      const sockCharlieNode3 = await connectToNode(2, tokenCharlie);

      await new Promise(r => setTimeout(r, 80));

      // All 3 nodes observe all 3 users in shared active_users presence hash
      expect(await nodes[0].coordMgr.getActiveUsersCount()).toBe(3);
      expect(await nodes[2].coordMgr.isUserActive(String(alice._id))).toBe(true);

      // Multi-tab Alice on Backend 2: disconnecting Backend 1 keeps Alice online on Backend 2
      const sockAliceNode2 = await connectToNode(1, tokenAlice);
      await new Promise(r => setTimeout(r, 50));
      sockAliceNode1.disconnect();
      await new Promise(r => setTimeout(r, 80));
      expect(await nodes[2].coordMgr.isUserActive(String(alice._id))).toBe(true);

      // Cross-instance DM: Alice (Backend 2) -> Charlie (Backend 3)
      const charlieDmPromise = new Promise(resolve => sockCharlieNode3.once('message:received', resolve));
      const dmAck = await new Promise((resolve) => {
        sockAliceNode2.emit('message:send', {
          receiverId: String(charlie._id),
          content: 'Cross-instance DM via shared Redis',
          clientTempId: 'p13-dm-1'
        }, resolve);
      });
      expect(dmAck.ok).toBe(true);
      const receivedDm = await charlieDmPromise;
      expect(receivedDm.message.content).toBe('Cross-instance DM via shared Redis');

      // Cross-instance group broadcast across Node 1/2/3
      const group = await ChatGroup.create({
        name: 'Cross-Node Ops Group',
        admin: alice._id,
        admins: [alice._id],
        members: [alice._id, bob._id, charlie._id]
      });
      const bobGrpPromise = new Promise(resolve => sockBobNode2.once('message:received', resolve));
      const charlieGrpPromise = new Promise(resolve => sockCharlieNode3.once('message:received', resolve));

      const grpAck = await new Promise((resolve) => {
        sockAliceNode2.emit('message:send', {
          receiverId: `group_${group._id}`,
          content: 'Broadcast across 3 instances!',
          clientTempId: 'p13-grp-1'
        }, resolve);
      });
      expect(grpAck.ok).toBe(true);

      const [bobGrp, charlieGrp] = await Promise.all([bobGrpPromise, charlieGrpPromise]);
      expect(bobGrp.message.content).toBe('Broadcast across 3 instances!');
      expect(charlieGrp.message.content).toBe('Broadcast across 3 instances!');
    });

    it('delivers incoming calls and WebRTC signalling across different backend instances', async () => {
      const sockAliceNode1 = await connectToNode(0, tokenAlice);
      const sockCharlieNode3 = await connectToNode(2, tokenCharlie);
      await new Promise(r => setTimeout(r, 60));

      const incomingPromise = new Promise(resolve => sockCharlieNode3.once('call:incoming', resolve));
      const reqAck = await new Promise((resolve) => {
        sockAliceNode1.emit('call:request', {
          receiverId: String(charlie._id),
          isVideo: true,
          callerName: 'Alice Node1'
        }, resolve);
      });
      expect(reqAck.ok).toBe(true);

      const incoming = await incomingPromise;
      expect(incoming.callId).toBe(reqAck.callId);

      // Charlie on Backend 3 answers -> Alice on Backend 1 gets call:accepted
      const acceptedPromise = new Promise(resolve => sockAliceNode1.once('call:accepted', resolve));
      sockCharlieNode3.emit('call:answer', { callerId: String(alice._id), callId: reqAck.callId });
      const accepted = await acceptedPromise;
      expect(accepted.calleeId).toBe(String(charlie._id));

      // Signalling relays Node 1 -> Node 3 cleanly
      const signalPromise = new Promise(resolve => sockCharlieNode3.once('call:signal', resolve));
      sockAliceNode1.emit('call:signal', {
        callId: reqAck.callId,
        targetId: String(charlie._id),
        signal: { type: 'offer', sdp: 'v=0cross-instance' }
      });
      const relayed = await signalPromise;
      expect(relayed.signal.sdp).toBe('v=0cross-instance');

      const endPromise = new Promise(resolve => sockCharlieNode3.once('call:ended', resolve));
      sockAliceNode1.emit('call:end', {
        callId: reqAck.callId,
        targetId: String(charlie._id),
        reason: 'ended'
      });
      const ended = await endPromise;
      expect(ended.callId).toBe(reqAck.callId);

      await new Promise(r => setTimeout(r, 80));
      const savedRecord = await CallRecord.findOne({ callId: reqAck.callId });
      expect(savedRecord.status).toBe('ended');
      const callLogs = await Message.find({ messageType: 'call-log' });
      expect(callLogs.length).toBeGreaterThanOrEqual(1);
    });

    it('enforces distributed cron locks & notification dedup, preserves local cache, and handles Redis disconnect/recovery safely', async () => {
      // Local cache remains functional & isolated
      await cache.set('local:contests:cache', { count: 42 }, 60);
      expect(await cache.get('local:contests:cache')).toEqual({ count: 42 });

      // Distributed cron lock across 3 nodes: strictly 1 acquires, 2 skip
      const lockResults = await Promise.all([
        nodes[0].coordMgr.acquireLock('activity:cron:lock:daily-reminders', 300),
        nodes[1].coordMgr.acquireLock('activity:cron:lock:daily-reminders', 300),
        nodes[2].coordMgr.acquireLock('activity:cron:lock:daily-reminders', 300)
      ]);
      const winners = lockResults.filter(r => r.acquired);
      expect(winners.length).toBe(1);
      await nodes[0].coordMgr.releaseLock('activity:cron:lock:daily-reminders', winners[0].lockValue);
      const afterRelease = await nodes[2].coordMgr.acquireLock('activity:cron:lock:daily-reminders', 300);
      expect(afterRelease.acquired).toBe(true);

      // Distributed notification deduplication across 3 instances
      const dedup1 = await nodes[0].coordMgr.setNX('notif:dedup:evt-p13', true, 86400);
      const dedup2 = await nodes[1].coordMgr.setNX('notif:dedup:evt-p13', true, 86400);
      const dedup3 = await nodes[2].coordMgr.setNX('notif:dedup:evt-p13', true, 86400);
      expect([dedup1, dedup2, dedup3]).toEqual([true, false, false]);

      // Healthy diagnostics
      const healthyDiag = await nodes[0].coordMgr.getDiagnostics();
      expect(healthyDiag.sharedConfigured).toBe(true);
      expect(healthyDiag.crossInstanceCoordinated).toBe(true);
      expect(healthyDiag.status).toBe('healthy');
      expect(healthyDiag.connected).toBe(true);

      // Simulated shared Redis outage -> reports failing & never throws or exposes credentials
      nodes[0].rawClient.isReady = false;
      nodes[0].rawClient.emit('reconnecting');
      nodes[0].rawClient.emit('error', new Error('ECONNRESET'));

      const downDiag = await nodes[0].coordMgr.getDiagnostics();
      expect(downDiag.connected).toBe(false);
      expect(downDiag.crossInstanceCoordinated).toBe(false);
      expect(downDiag.status).toBe('failing');
      expect(JSON.stringify(downDiag)).not.toContain('shared-coord.example');

      // Recovery on ready
      nodes[0].rawClient.isReady = true;
      nodes[0].rawClient.emit('ready');
      const recoveredDiag = await nodes[0].coordMgr.getDiagnostics();
      expect(recoveredDiag.connected).toBe(true);
      expect(recoveredDiag.crossInstanceCoordinated).toBe(true);
      expect(recoveredDiag.status).toBe('healthy');
    });
  });

  describe('Metered TURN Integration, Safe Telemetry & Health Diagnostics', () => {
    const savedEnv = { ...process.env };
    let axiosGetSpy;

    afterEach(() => {
      process.env = { ...savedEnv };
      if (axiosGetSpy) {
        axiosGetSpy.mockRestore();
        axiosGetSpy = null;
      }
    });

    it('enforces auth on /api/calls/ice-config, caches Metered ephemeral credentials without exposing API keys, and handles Metered failures safely', async () => {
      const unauth = await request(app).get('/api/calls/ice-config');
      expect(unauth.status).toBe(401);

      process.env.METERED_DOMAIN = 'alumnex.metered.live';
      process.env.METERED_API_KEY = 'metered-secret-key-xyz-999';
      delete process.env.TURN_SHARED_SECRET;
      delete process.env.TURN_URLS;

      axiosGetSpy = jest.spyOn(axios, 'get').mockResolvedValueOnce({
        data: [
          { urls: 'stun:stun.relay.metered.ca:80' },
          { urls: 'turn:global.relay.metered.ca:80', username: 'ephemeral-u1', credential: 'ephemeral-c1' },
          { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: 'ephemeral-u1', credential: 'ephemeral-c1' }
        ]
      });

      const firstRes = await request(app)
        .get('/api/calls/ice-config')
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(firstRes.status).toBe(200);
      expect(firstRes.headers['cache-control']).toMatch(/no-store/i);
      expect(firstRes.body.turnConfigured).toBe(true);
      expect(firstRes.body.turnProvider).toBe('metered-ephemeral-api');
      expect(firstRes.body.ttlSeconds).toBe(3600);
      expect(firstRes.body.iceServers.some(s => String(s.urls).startsWith('turns:'))).toBe(true);
      expect(JSON.stringify(firstRes.body)).not.toContain('metered-secret-key-xyz-999');

      // Second request should hit local cache rather than external Metered API
      const secondRes = await request(app)
        .get('/api/calls/ice-config')
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(secondRes.status).toBe(200);
      expect(axiosGetSpy).toHaveBeenCalledTimes(1);

      // Clear cache and test safe fail-closed STUN fallback if Metered API rejects
      await cache.del('turn:metered:ephemeral');
      axiosGetSpy.mockRejectedValueOnce(new Error('503 Upstream timeout'));

      const failRes = await request(app)
        .get('/api/calls/ice-config')
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(failRes.status).toBe(200);
      expect(failRes.body.turnConfigured).toBe(false);
      expect(failRes.body.turnProvider).toBe('stun-only');
    });

    it('reports real Redis/Coordination/TURN/LiveKit state in /api/health and incidentService, and validates /api/calls/telemetry', async () => {
      const telInvalid = await request(app)
        .post('/api/calls/telemetry')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ event: 'arbitrary_unknown_event' });
      expect(telInvalid.status).toBe(400);

      const telOk = await request(app)
        .post('/api/calls/telemetry')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ event: 'call_setup_measured', setupTimeMs: 920 });
      expect(telOk.status).toBe(202);

      const healthRes = await request(app).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.dependencies.coordinationRedis).toBeDefined();
      expect(healthRes.body.dependencies.coordinationRedis.crossInstanceCoordinated).toBe(false);
      expect(healthRes.body.dependencies.webrtcTurn).toBeDefined();
      expect(healthRes.body.dependencies.livekitSfu).toBeDefined();
      expect(healthRes.body.dependencies.webrtcTelemetry.avgSetupTimeMs).toBe(920);

      const integrationHealth = await incidentService.getIntegrationHealth();
      expect(integrationHealth.integrations.redis).toBeDefined();
      expect(integrationHealth.integrations.coordinationRedis).toBeDefined();
      expect(integrationHealth.integrations.coordinationRedis.status).toBe('unconfigured');
      expect(integrationHealth.integrations.webrtcTurn.status).toBe('unconfigured');
      expect(integrationHealth.integrations.livekitSfu.status).toBe('unconfigured');
    });
  });
});
