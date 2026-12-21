const http = require('http');
const { EventEmitter } = require('events');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const { Server } = require('socket.io');
const { io: ioClient } = require('../../frontend/node_modules/socket.io-client');
const { app } = require('../server');
const socketHandler = require('../socket/socketHandler');
const { createCoordinationManager } = require('../utils/coordinationRedis');
const { connect, closeDatabase, clearDatabase } = require('./setup');
const User = require('../models/User');
const ChatGroup = require('../models/ChatGroup');
const CallRecord = require('../models/CallRecord');
const Message = require('../models/Message');

function createSharedMockHashRedis() {
  const hashes = new Map();
  const kv = new Map();
  const client = new EventEmitter();
  client.isOpen = true;
  client.isReady = true;
  client.ping = async () => 'PONG';
  client.duplicate = () => client;
  client.connect = async () => {};
  client.quit = async () => {};
  client.hSet = async (key, field, value) => {
    if (!hashes.has(key)) hashes.set(key, new Map());
    hashes.get(key).set(String(field), String(value));
    return 1;
  };
  client.hDel = async (key, field) => {
    if (!hashes.has(key)) return 0;
    return hashes.get(key).delete(String(field)) ? 1 : 0;
  };
  client.hGetAll = async (key) => {
    const h = hashes.get(key);
    if (!h) return {};
    const out = {};
    h.forEach((v, k) => { out[k] = v; });
    return out;
  };
  client.set = async (k, v) => { kv.set(k, v); return 'OK'; };
  client.get = async (k) => kv.get(k) || null;
  return { client, hashes };
}

describe('Final Communication Hardening — 1:1 Lifecycle, LiveKit Group Flow, Multi-Instance Presence & Security', () => {
  let alice;
  let bob;
  let charlie;
  let tokenAlice;
  let tokenBob;
  let tokenCharlie;
  let httpServer;
  let ioServer;
  let port;
  const liveSockets = [];

  const connectUserSocket = (token) => new Promise((resolve, reject) => {
    const s = ioClient(`http://127.0.0.1:${port}`, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true
    });
    liveSockets.push(s);
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'final-comm-hardening-secret-key-0123456789';
    await connect();
    httpServer = http.createServer(app);
    ioServer = new Server(httpServer, { cors: { origin: '*' } });
    app.set('io', ioServer);
    socketHandler(ioServer);
    await new Promise(resolve => httpServer.listen(0, resolve));
    port = httpServer.address().port;
  });

  afterAll(async () => {
    liveSockets.forEach((s) => { try { s.disconnect(); } catch {} });
    await new Promise(resolve => ioServer.close(resolve));
    await closeDatabase();
  });

  beforeEach(async () => {
    liveSockets.splice(0).forEach((s) => { try { s.disconnect(); } catch {} });
    await clearDatabase();
    alice = await User.create({
      name: 'Alice Caller',
      email: 'alice.hardening@test.edu',
      password: 'Password123!',
      role: 'student',
      photo: 'https://cdn.example.com/alice.png',
      isVerified: true,
      isActive: true
    });
    bob = await User.create({
      name: 'Bob Callee',
      email: 'bob.hardening@test.edu',
      password: 'Password123!',
      role: 'alumni',
      photo: 'https://cdn.example.com/bob.png',
      isVerified: true,
      isActive: true
    });
    charlie = await User.create({
      name: 'Charlie Outsider',
      email: 'charlie.hardening@test.edu',
      password: 'Password123!',
      role: 'student',
      isVerified: true,
      isActive: true
    });

    tokenAlice = jwt.sign({ id: alice._id, role: alice.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
    tokenBob = jwt.sign({ id: bob._id, role: bob.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
    tokenCharlie = jwt.sign({ id: charlie._id, role: charlie.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
  });

  describe('1:1 Call Lifecycle, Authorization & Signalling', () => {
    it('completes full 1:1 call initiation, avatar delivery, answer, connect, end, server duration & call-log persistence', async () => {
      const sockAlice = await connectUserSocket(tokenAlice);
      const sockBob = await connectUserSocket(tokenBob);

      const incomingPromise = new Promise(resolve => sockBob.once('call:incoming', resolve));
      const acceptedPromise = new Promise(resolve => sockAlice.once('call:accepted', resolve));
      const endedPromise = new Promise(resolve => sockBob.once('call:ended', resolve));
      const logPromise = new Promise(resolve => sockBob.on('message:received', (d) => {
        if (d?.message?.messageType === 'call-log') resolve(d.message);
      }));

      const callId = `call-e2e-${Date.now()}`;
      const ack = await new Promise((resolve) => {
        sockAlice.emit('call:request', {
          callId,
          receiverId: String(bob._id),
          callerName: alice.name,
          isVideo: true
        }, resolve);
      });
      expect(ack.ok).toBe(true);
      expect(ack.status).toBe('ringing');

      const incoming = await incomingPromise;
      expect(incoming.callId).toBe(callId);
      expect(incoming.callerName).toBe('Alice Caller');
      expect(incoming.callerPhoto).toBe('https://cdn.example.com/alice.png');
      expect(incoming.isVideo).toBe(true);

      // Charlie cannot inject signalling or answer into Alice/Bob's session
      const sockCharlie = await connectUserSocket(tokenCharlie);
      const spoofErrPromise = new Promise(resolve => sockCharlie.once('call:error', resolve));
      sockCharlie.emit('call:signal', { callId, targetId: String(bob._id), signal: { type: 'offer', sdp: 'spoof' } });
      const spoofErr = await spoofErrPromise;
      expect(spoofErr.message).toMatch(/Unauthorized/i);

      sockBob.emit('call:answer', { callId, callerId: String(alice._id) });
      const accepted = await acceptedPromise;
      expect(accepted.callId).toBe(callId);

      sockAlice.emit('call:connected', { callId });
      await new Promise(r => setTimeout(r, 80));
      sockAlice.emit('call:end', { callId, targetId: String(bob._id), reason: 'ended' });

      const ended = await endedPromise;
      expect(ended.callId).toBe(callId);
      expect(ended.reason).toBe('ended');

      const callLogMsg = await logPromise;
      expect(callLogMsg.messageType).toBe('call-log');

      const record = await CallRecord.findOne({ callId });
      expect(record.status).toBe('ended');
      expect(record.answeredAt).toBeTruthy();
      expect(record.endedAt).toBeTruthy();
    });

    it('handles offline, busy, rejected, and abrupt disconnect cleanup accurately', async () => {
      const sockAlice = await connectUserSocket(tokenAlice);

      // Offline recipient -> missed record + offline ack
      const offAck = await new Promise((resolve) => {
        sockAlice.emit('call:request', {
          callId: 'call-offline-1',
          receiverId: String(bob._id),
          isVideo: false
        }, resolve);
      });
      expect(offAck.ok).toBe(false);
      expect(offAck.reason).toBe('offline');
      const offRec = await CallRecord.findOne({ callId: 'call-offline-1' });
      expect(offRec.status).toBe('missed');

      // Busy & Rejected & Disconnect flows
      const sockBob = await connectUserSocket(tokenBob);
      const sockCharlie = await connectUserSocket(tokenCharlie);

      const incPromise = new Promise(resolve => sockBob.once('call:incoming', resolve));
      await new Promise((resolve) => {
        sockAlice.emit('call:request', {
          callId: 'call-busy-base',
          receiverId: String(bob._id),
          isVideo: false
        }, resolve);
      });
      await incPromise;

      const busyAck = await new Promise((resolve) => {
        sockCharlie.emit('call:request', {
          callId: 'call-busy-attempt',
          receiverId: String(bob._id),
          isVideo: false
        }, resolve);
      });
      expect(busyAck.ok).toBe(false);
      expect(busyAck.reason).toBe('busy');

      const rejPromise = new Promise(resolve => sockAlice.once('call:ended', resolve));
      sockBob.emit('call:end', { callId: 'call-busy-base', targetId: String(alice._id), reason: 'rejected' });
      const rejEv = await rejPromise;
      expect(rejEv.reason).toBe('rejected');

      // Dangling call cleanup on abrupt socket disconnect
      const inc2 = new Promise(resolve => sockBob.once('call:incoming', resolve));
      await new Promise((resolve) => {
        sockAlice.emit('call:request', {
          callId: 'call-disconnect-clean',
          receiverId: String(bob._id),
          isVideo: true
        }, resolve);
      });
      await inc2;
      const peerEnded = new Promise(resolve => sockBob.once('call:ended', resolve));
      sockAlice.disconnect();
      const endOnDrop = await peerEnded;
      expect(endOnDrop.reason).toBe('disconnect');
      const cleaned = await CallRecord.findOne({ callId: 'call-disconnect-clean' });
      expect(cleaned.status).toBe('missed');
      expect(cleaned.endReason).toBe('disconnect');
    });
  });

  describe('LiveKit Group Call Lifecycle, Eviction & Rate Limits', () => {
    const savedEnv = { ...process.env };
    let axiosPostSpy;

    beforeEach(() => {
      process.env.LIVEKIT_URL = 'wss://alumnex.livekit.cloud';
      process.env.LIVEKIT_API_KEY = 'lk-test-api-key';
      process.env.LIVEKIT_API_SECRET = 'lk-test-api-secret-value-000111';
      delete process.env.SFU_TOKEN_RATE_LIMIT_MAX;
    });

    afterEach(() => {
      process.env = { ...savedEnv };
      if (axiosPostSpy) {
        axiosPostSpy.mockRestore();
        axiosPostSpy = null;
      }
    });

    it('reuses active group call sessions, notifies online members, updates counts on leave, and evicts removed members server-side', async () => {
      const grp = await ChatGroup.create({
        name: 'Final Audit Study Room',
        admin: alice._id,
        admins: [alice._id],
        members: [alice._id, bob._id]
      });

      const sockBob = await connectUserSocket(tokenBob);
      const startedPromise = new Promise(resolve => sockBob.once('group:call:started', resolve));

      // Alice starts group video call
      const startRes = await request(app)
        .post('/api/calls/sfu-token')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ groupId: String(grp._id), callType: 'video' });
      expect(startRes.status).toBe(200);
      expect(startRes.body.isNewSession).toBe(true);
      expect(startRes.body.participantCount).toBe(1);

      const startedEvent = await startedPromise;
      expect(startedEvent.groupName).toBe('Final Audit Study Room');
      expect(startedEvent.callId).toBe(startRes.body.callId);
      expect(startedEvent.callType).toBe('video');

      // Active check endpoint discovers live group session
      const activeRes = await request(app)
        .get(`/api/calls/group/${grp._id}/active`)
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(activeRes.status).toBe(200);
      expect(activeRes.body.active).toBe(true);
      expect(activeRes.body.callId).toBe(startRes.body.callId);

      // Non-member blocked
      const nonMem = await request(app)
        .get(`/api/calls/group/${grp._id}/active`)
        .set('Authorization', `Bearer ${tokenCharlie}`);
      expect(nonMem.status).toBe(403);

      // Bob joins existing call -> reuses callId without creating duplicate CallRecord
      const joinRes = await request(app)
        .post('/api/calls/sfu-token')
        .set('Authorization', `Bearer ${tokenBob}`)
        .send({ groupId: String(grp._id), callType: 'video' });
      expect(joinRes.status).toBe(200);
      expect(joinRes.body.isNewSession).toBe(false);
      expect(joinRes.body.callId).toBe(startRes.body.callId);
      expect(joinRes.body.participantCount).toBe(2);

      // Admin removes Bob -> triggers LiveKit RemoveParticipant Twirp call & emits group:removed
      axiosPostSpy = jest.spyOn(axios, 'post').mockResolvedValueOnce({ data: {} });
      const removedEventPromise = new Promise(resolve => sockBob.once('group:removed', resolve));
      const kickRes = await request(app)
        .delete(`/api/messages/group/${grp._id}/participants/${bob._id}`)
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(kickRes.status).toBe(200);
      await removedEventPromise;
      expect(axiosPostSpy).toHaveBeenCalledWith(
        'https://alumnex.livekit.cloud/twirp/livekit.RoomService/RemoveParticipant',
        { room: `alumnex-group-${grp._id}`, identity: String(bob._id) },
        expect.any(Object)
      );

      // Alice leaves -> room ends cleanly when participant count hits 0
      const endedEventPromise = new Promise(resolve => {
        const sockAlice = connectUserSocket(tokenAlice);
        sockAlice.then(s => s.once('group:call:ended', resolve));
      });
      const leaveRes = await request(app)
        .post('/api/calls/sfu-leave')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ groupId: String(grp._id), callId: startRes.body.callId });
      expect(leaveRes.status).toBe(200);
      expect(leaveRes.body.active).toBe(false);
      expect(leaveRes.body.participantCount).toBe(0);
      const endedGrp = await endedEventPromise;
      expect(endedGrp.callId).toBe(startRes.body.callId);
    });

    it('enforces sfuTokenLimiter rate limiting on POST /api/calls/sfu-token', async () => {
      process.env.SFU_TOKEN_RATE_LIMIT_MAX = '2';
      const grp = await ChatGroup.create({
        name: 'Rate Limit Group',
        admin: alice._id,
        admins: [alice._id],
        members: [alice._id]
      });

      const r1 = await request(app).post('/api/calls/sfu-token').set('Authorization', `Bearer ${tokenCharlie}`).send({ groupId: String(grp._id) });
      const r2 = await request(app).post('/api/calls/sfu-token').set('Authorization', `Bearer ${tokenCharlie}`).send({ groupId: String(grp._id) });
      const r3 = await request(app).post('/api/calls/sfu-token').set('Authorization', `Bearer ${tokenCharlie}`).send({ groupId: String(grp._id) });
      expect(r1.status).toBe(403);
      expect(r2.status).toBe(403);
      expect(r3.status).toBe(429);
      expect(r3.body.code).toBe('RATE_LIMIT_SFU_TOKEN');
    });
  });

  describe('Multi-Instance Presence Isolation, TTL Expiry & Production Health Degradation', () => {
    it('prevents instance A from removing instance B active presence and expires stale crashed sessions', async () => {
      const { client, hashes } = createSharedMockHashRedis();
      const coordA = createCoordinationManager({
        url: 'redis://shared.example:6379',
        injectedClient: client,
        instanceId: 'backend-1',
        presenceTtlSeconds: 60,
        skipAutoConnect: true
      });
      const coordB = createCoordinationManager({
        url: 'redis://shared.example:6379',
        injectedClient: client,
        instanceId: 'backend-2',
        presenceTtlSeconds: 60,
        skipAutoConnect: true
      });

      // Duplicate adapter call is idempotent
      const fakeIo = { adapter: jest.fn() };
      const firstAttach = await coordA.initSocketAdapter(fakeIo, () => 'mock-adapter');
      const secondAttach = await coordA.initSocketAdapter(fakeIo, () => 'mock-adapter');
      expect(firstAttach.connected).toBe(true);
      expect(secondAttach.connected).toBe(true);
      expect(fakeIo.adapter).toHaveBeenCalledTimes(1);

      // User X connected on both Instance A and Instance B
      await coordA.setActiveUser('user-x', { userName: 'User X', role: 'student' });
      await coordB.setActiveUser('user-x', { userName: 'User X', role: 'student' });
      expect(await coordA.isUserActive('user-x')).toBe(true);

      // Instance A tab closes -> User X stays online via Instance B!
      await coordA.removeActiveUser('user-x');
      expect(await coordB.isUserActive('user-x')).toBe(true);
      expect(await coordA.getActiveUsersCount()).toBe(1);

      // Crashed dead session with expired timestamp is lazily evicted
      hashes.get('active_users_instances').set(
        'ghost-user::backend-dead',
        JSON.stringify({ userId: 'ghost-user', userName: 'Ghost', expiresAtMs: Date.now() - 5000 })
      );
      expect(await coordA.isUserActive('ghost-user')).toBe(false);
      expect(await coordA.getActiveUsersCount()).toBe(1);

      // Instance B closes -> now User X goes offline globally
      await coordB.removeActiveUser('user-x');
      expect(await coordA.isUserActive('user-x')).toBe(false);
      expect(await coordA.getActiveUsersCount()).toBe(0);
    });

    it('reports degraded coordination in GET /api/health when NODE_ENV=production lacks SOCKET_REDIS_URL', async () => {
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        const res = await request(app).get('/api/health');
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('degraded');
        expect(res.body.coordinationStatus).toBe('degraded');
        expect(res.body.dependencies.coordinationRedis.crossInstanceCoordinated).toBe(false);
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });
  });
});
