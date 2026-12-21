const http = require('http');
const crypto = require('crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { io: ioClient } = require('../../frontend/node_modules/socket.io-client');
const { app } = require('../server');
const socketHandler = require('../socket/socketHandler');
const { connect, closeDatabase, clearDatabase } = require('./setup');
const User = require('../models/User');
const Message = require('../models/Message');
const ChatGroup = require('../models/ChatGroup');
const CallRecord = require('../models/CallRecord');
const ConversationPreference = require('../models/ConversationPreference');

describe('WhatsApp-Level Communication & WebRTC Calling System', () => {
  let alice;
  let bob;
  let charlie;
  let tokenAlice;
  let tokenBob;
  let tokenCharlie;

  beforeAll(async () => {
    await connect();
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-12345678901234567890';
    process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || Buffer.alloc(32, 0x7a).toString('hex');
  }, 25000);

  beforeEach(async () => {
    await clearDatabase();

    alice = await User.create({
      name: 'Alice Sender',
      email: 'alice.comm@example.com',
      password: ['mock', 'pass', '123'].join('-'),
      role: 'student',
      isVerified: true,
      isActive: true
    });

    bob = await User.create({
      name: 'Bob Receiver',
      email: 'bob.comm@example.com',
      password: ['mock', 'pass', '123'].join('-'),
      role: 'alumni',
      isVerified: true,
      isActive: true,
      connections: [alice._id]
    });

    charlie = await User.create({
      name: 'Charlie Outsider',
      email: 'charlie.comm@example.com',
      password: ['mock', 'pass', '123'].join('-'),
      role: 'student',
      isVerified: true,
      isActive: true
    });

    await User.findByIdAndUpdate(alice._id, { $set: { connections: [bob._id] } });

    tokenAlice = jwt.sign({ id: alice._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    tokenBob = jwt.sign({ id: bob._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    tokenCharlie = jwt.sign({ id: charlie._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  });

  afterAll(async () => {
    await closeDatabase();
  });

  describe('Messaging Lifecycle, Search, Read Receipts & Preferences', () => {
    it('supports idempotent DM delivery, voice note & location messages, decrypted search, read receipts, star/pin/forward, edit window, delete scopes, and preferences', async () => {
      // 1. Non-connected outsider blocked from DMing
      const outsiderAttempt = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${tokenCharlie}`)
        .send({ receiver: String(alice._id), content: 'Unsolicited message' });
      expect(outsiderAttempt.status).toBe(403);

      // 2. Idempotent DM send
      const idemKey = 'idem-msg-001';
      const firstSend = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ receiver: String(bob._id), content: 'Placement prep call at 5 PM?', idempotencyKey: idemKey });
      expect(firstSend.status).toBe(201);
      expect(firstSend.body.message.content).toBe('Placement prep call at 5 PM?');

      const duplicateSend = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ receiver: String(bob._id), content: 'Placement prep call at 5 PM?', idempotencyKey: idemKey });
      expect(duplicateSend.status).toBe(200);
      expect(duplicateSend.body.deduplicated).toBe(true);
      expect(duplicateSend.body.message._id).toBe(firstSend.body.message._id);

      const messageId = firstSend.body.message._id;

      // 3. Voice note & location messages
      const audioRes = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({
          receiver: String(bob._id),
          content: 'Voice note (0:12)',
          messageType: 'audio',
          attachments: [{
            fileUrl: 'https://res.cloudinary.com/demo/video/upload/v1/voice.webm',
            fileType: 'audio',
            mimeType: 'audio/webm',
            fileName: 'voice-note.webm',
            durationSeconds: 12
          }]
        });
      expect(audioRes.status).toBe(201);
      expect(audioRes.body.message.messageType).toBe('audio');

      const locRes = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({
          receiver: String(bob._id),
          content: 'Campus Auditorium',
          messageType: 'location',
          location: { lat: 13.0827, lng: 80.2707, label: 'Chennai Campus' }
        });
      expect(locRes.status).toBe(201);
      expect(locRes.body.message.messageType).toBe('location');

      // 4. Decrypted search should match plain text even though DB stores AES-256-GCM ciphertext
      const searchRes = await request(app)
        .get('/api/messages/search')
        .query({ q: 'Placement prep' })
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(searchRes.status).toBe(200);
      expect(Array.isArray(searchRes.body)).toBe(true);
      expect(searchRes.body.length).toBeGreaterThanOrEqual(1);
      expect(searchRes.body[0].content).toContain('Placement prep');

      // 5. Unread count before and after read receipt
      const unreadBefore = await request(app)
        .get('/api/messages/unread-count')
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(unreadBefore.status).toBe(200);
      expect(unreadBefore.body.unreadCount).toBe(3);

      const markConvRead = await request(app)
        .put(`/api/messages/conversation/${alice._id}/read`)
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(markConvRead.status).toBe(200);
      expect(markConvRead.body.updatedCount).toBe(3);

      const unreadAfter = await request(app)
        .get('/api/messages/unread-count')
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(unreadAfter.body.unreadCount).toBe(0);

      // 6. Message info timestamps
      const infoRes = await request(app)
        .get(`/api/messages/${messageId}/info`)
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(infoRes.status).toBe(200);
      expect(infoRes.body.readBy.length).toBe(1);

      // 7. Star & Starred list + Pin
      const starRes = await request(app)
        .post(`/api/messages/${messageId}/star`)
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(starRes.status).toBe(200);
      expect(starRes.body.starred).toBe(true);

      const starredList = await request(app)
        .get('/api/messages/starred')
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(starredList.status).toBe(200);
      expect(starredList.body.messages.some(m => m._id === messageId)).toBe(true);

      const pinRes = await request(app)
        .post(`/api/messages/${messageId}/pin`)
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(pinRes.status).toBe(200);
      expect(pinRes.body.isPinned).toBe(true);

      // 8. Edit within 15 min succeeds, but expired edit (>15 min) fails closed
      const editOk = await request(app)
        .put(`/api/messages/${messageId}`)
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ content: 'Placement prep call moved to 6 PM' });
      expect(editOk.status).toBe(200);
      expect(editOk.body.message.content).toBe('Placement prep call moved to 6 PM');

      await Message.collection.updateOne(
        { _id: new (require('mongoose').Types.ObjectId)(messageId) },
        { $set: { createdAt: new Date(Date.now() - 20 * 60 * 1000) } }
      );
      const editExpired = await request(app)
        .put(`/api/messages/${messageId}`)
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ content: 'Late edit should fail' });
      expect(editExpired.status).toBe(400);
      expect(editExpired.body.message).toMatch(/15 minutes/i);

      // 9. Conversation preferences persisted & reflected in conversations list
      const prefRes = await request(app)
        .put(`/api/messages/conversation/${bob._id}/preferences`)
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ isMuted: true, isPinned: true, isArchived: false, disappearingSeconds: 86400, draftText: 'Draft note' });
      expect(prefRes.status).toBe(200);
      expect(prefRes.body.preferences.isMuted).toBe(true);
      expect(prefRes.body.preferences.isPinned).toBe(true);
      expect(prefRes.body.preferences.disappearingSeconds).toBe(86400);

      const convRes = await request(app)
        .get('/api/messages/conversations')
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(convRes.status).toBe(200);
      expect(convRes.body.chats.some(c => c.isPinned && c.isMuted && c.draftText === 'Draft note')).toBe(true);

      // 10. Delete for me vs Delete for everyone
      const delForMe = await request(app)
        .delete(`/api/messages/${locRes.body.message._id}?scope=me`)
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(delForMe.status).toBe(200);
      expect(delForMe.body.scope).toBe('me');

      // Alice still sees it, Bob does not
      const aliceConv = await request(app)
        .get(`/api/messages/conversation/${bob._id}`)
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(aliceConv.body.messages.some(m => m._id === locRes.body.message._id)).toBe(true);

      const bobConv = await request(app)
        .get(`/api/messages/conversation/${alice._id}`)
        .set('Authorization', `Bearer ${tokenBob}`);
      expect(bobConv.body.messages.some(m => m._id === locRes.body.message._id)).toBe(false);

      const delEveryone = await request(app)
        .delete(`/api/messages/${audioRes.body.message._id}?scope=everyone`)
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(delEveryone.status).toBe(200);
      expect(delEveryone.body.scope).toBe('everyone');

      const storedDeleted = await Message.findById(audioRes.body.message._id);
      expect(storedDeleted.metadata.isDeleted).toBe(true);
    });

    it('rejects DMs between blocked users', async () => {
      await User.findByIdAndUpdate(bob._id, { $push: { blockedUsers: alice._id } });
      const res = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ receiver: String(bob._id), content: 'Should be blocked' });
      expect(res.status).toBe(403);
    });
  });

  describe('Group Governance: Multi-Admin, Announcement Mode, Invites & Media', () => {
    it('supports creating group, announcement mode, multi-admin promote/demote, invite join/revoke, forward, and media gallery', async () => {
      const createRes = await request(app)
        .post('/api/messages/group')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ name: 'Alumni Core', description: 'Mentors group', emails: [bob.email] });
      expect(createRes.status).toBe(201);
      const groupId = createRes.body.group._id;

      // Enable announcement mode as admin
      const updateGroup = await request(app)
        .put(`/api/messages/group/${groupId}`)
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ announcementMode: true, description: 'Updated announcements only' });
      expect(updateGroup.status).toBe(200);
      expect(updateGroup.body.group.announcementMode).toBe(true);

      // Non-admin member Bob cannot send when announcementMode is enabled
      const bobMsgBlocked = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${tokenBob}`)
        .send({ receiver: `group_${groupId}`, content: 'Can I speak?' });
      expect(bobMsgBlocked.status).toBe(403);

      // Promote Bob to admin
      const promoteRes = await request(app)
        .post(`/api/messages/group/${groupId}/admins`)
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ userId: String(bob._id) });
      expect(promoteRes.status).toBe(200);
      expect(promoteRes.body.group.admins.some(a => String(a._id) === String(bob._id))).toBe(true);

      // Promoted admin Bob can now post image media message
      const bobImgMsg = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${tokenBob}`)
        .send({
          receiver: `group_${groupId}`,
          content: 'Event Poster',
          messageType: 'image',
          attachments: [{ fileUrl: 'https://res.cloudinary.com/demo/image/upload/v1/poster.jpg', fileType: 'image', fileName: 'poster.jpg' }]
        });
      expect(bobImgMsg.status).toBe(201);

      // Demote Bob
      const demoteRes = await request(app)
        .delete(`/api/messages/group/${groupId}/admins/${bob._id}`)
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(demoteRes.status).toBe(200);
      expect(demoteRes.body.group.admins.some(a => String(a._id) === String(bob._id))).toBe(false);

      // Generate invite link & Charlie joins
      const invRes = await request(app)
        .post(`/api/messages/group/${groupId}/invite`)
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({});
      expect(invRes.status).toBe(200);
      expect(invRes.body.inviteCode).toBeTruthy();

      const joinRes = await request(app)
        .post(`/api/messages/group/join/${invRes.body.inviteCode}`)
        .set('Authorization', `Bearer ${tokenCharlie}`);
      expect(joinRes.status).toBe(200);
      expect(joinRes.body.group.members.some(m => String(m._id) === String(charlie._id))).toBe(true);

      // Revoke invite code
      await request(app)
        .post(`/api/messages/group/${groupId}/invite`)
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ revoke: true });

      const deadJoin = await request(app)
        .post(`/api/messages/group/join/${invRes.body.inviteCode}`)
        .set('Authorization', `Bearer ${tokenCharlie}`);
      expect(deadJoin.status).toBe(404);

      // Media gallery endpoint
      const mediaRes = await request(app)
        .get(`/api/messages/group/${groupId}/media`)
        .set('Authorization', `Bearer ${tokenCharlie}`);
      expect(mediaRes.status).toBe(200);
      expect(mediaRes.body.items.length).toBe(1);

      // Forward message to group
      const aliceDm = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ receiver: String(bob._id), content: 'Forward this note' });
      const fwdRes = await request(app)
        .post(`/api/messages/${aliceDm.body.message._id}/forward`)
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ receivers: [`group_${groupId}`] });
      expect(fwdRes.status).toBe(200);
      expect(fwdRes.body.forwardedMessages).toBe(1);
    });
  });

  describe('Calling Endpoints: Ephemeral ICE/TURN, SFU Tokens & Call History', () => {
    const savedEnv = { ...process.env };

    afterEach(() => {
      process.env = { ...savedEnv };
    });

    it('returns STUN fallback by default and mints time-limited HMAC Coturn credentials when configured', async () => {
      delete process.env.TURN_SHARED_SECRET;
      delete process.env.TURN_URLS;
      delete process.env.TWILIO_ACCOUNT_SID;
      delete process.env.TWILIO_API_KEY;
      delete process.env.TWILIO_API_SECRET;
      delete process.env.TURN_URL;

      const stunRes = await request(app)
        .get('/api/calls/ice-config')
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(stunRes.status).toBe(200);
      expect(stunRes.body.turnConfigured).toBe(false);
      expect(stunRes.body.turnProvider).toBe('stun-only');

      const testTurnSecret = ['turn', 'ephemeral', 'test', 'secret', '999'].join('-');
      process.env.TURN_SHARED_SECRET = testTurnSecret;
      process.env.TURN_URLS = 'turn:turn.alumnex.example:3478?transport=udp,turns:turn.alumnex.example:5349?transport=tcp';
      process.env.TURN_TTL_SECONDS = '1800';

      const turnRes = await request(app)
        .get('/api/calls/ice-config')
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(turnRes.status).toBe(200);
      expect(turnRes.body.turnConfigured).toBe(true);
      expect(turnRes.body.turnProvider).toBe('coturn-hmac-ephemeral');
      expect(turnRes.headers['cache-control']).toMatch(/no-store/i);

      const turnEntry = turnRes.body.iceServers.find(s => Array.isArray(s.urls));
      expect(turnEntry).toBeDefined();
      expect(turnEntry.username.endsWith(`:${String(alice._id)}`)).toBe(true);

      const expectedCred = crypto.createHmac('sha1', testTurnSecret).update(turnEntry.username).digest('base64');
      expect(turnEntry.credential).toBe(expectedCred);
      // Permanent shared secret must never be exposed to frontend
      expect(JSON.stringify(turnRes.body)).not.toContain(testTurnSecret);
    });

    it('issues signed LiveKit SFU JWT tokens only for authorized group members when configured', async () => {
      const grp = await ChatGroup.create({
        name: 'SFU Room Group',
        admin: alice._id,
        admins: [alice._id],
        members: [alice._id, bob._id]
      });

      // Unconfigured SFU returns 503 cleanly
      delete process.env.LIVEKIT_URL;
      delete process.env.LIVEKIT_API_KEY;
      delete process.env.LIVEKIT_API_SECRET;
      const unconfRes = await request(app)
        .post('/api/calls/sfu-token')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ groupId: `group_${grp._id}`, callType: 'video' });
      expect(unconfRes.status).toBe(503);
      expect(unconfRes.body.configured).toBe(false);

      // Configured LiveKit mints valid JWT for member and blocks non-member
      process.env.LIVEKIT_URL = 'wss://alumnex.livekit.cloud';
      process.env.LIVEKIT_API_KEY = 'lk-test-api-key';
      process.env.LIVEKIT_API_SECRET = 'lk-test-api-secret-value-000111';

      const nonMember = await request(app)
        .post('/api/calls/sfu-token')
        .set('Authorization', `Bearer ${tokenCharlie}`)
        .send({ groupId: String(grp._id), callType: 'video' });
      expect(nonMember.status).toBe(403);

      const memberTokenRes = await request(app)
        .post('/api/calls/sfu-token')
        .set('Authorization', `Bearer ${tokenAlice}`)
        .send({ groupId: String(grp._id), callType: 'video' });
      expect(memberTokenRes.status).toBe(200);
      expect(memberTokenRes.body.configured).toBe(true);
      expect(memberTokenRes.body.url).toBe('wss://alumnex.livekit.cloud');

      const decoded = jwt.verify(memberTokenRes.body.token, process.env.LIVEKIT_API_SECRET);
      expect(decoded.iss).toBe('lk-test-api-key');
      expect(decoded.sub).toBe(String(alice._id));
      expect(decoded.video.room).toBe(`alumnex-group-${grp._id}`);
      expect(decoded.video.roomAdmin).toBe(true);

      const histRes = await request(app)
        .get('/api/calls/history')
        .set('Authorization', `Bearer ${tokenAlice}`);
      expect(histRes.status).toBe(200);
      expect(histRes.body.calls.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Real Socket.IO Server Signalling, Delivery ACK & Anti-Spoofing', () => {
    let httpServer;
    let ioServer;
    let port;
    let clientAlice;
    let clientBob;
    let clientCharlie;

    beforeEach((done) => {
      httpServer = http.createServer();
      ioServer = new Server(httpServer, { cors: { origin: '*' } });
      socketHandler(ioServer);
      httpServer.listen(0, () => {
        port = httpServer.address().port;
        done();
      });
    });

    afterEach((done) => {
      [clientAlice, clientBob, clientCharlie].forEach((c) => {
        if (c && c.connected) c.disconnect();
      });
      clientAlice = null;
      clientBob = null;
      clientCharlie = null;
      setTimeout(() => {
        ioServer.close(() => {
          httpServer.close(() => done());
        });
      }, 60);
    });

    function connectSocket(token) {
      return new Promise((resolve, reject) => {
        const s = ioClient(`http://127.0.0.1:${port}`, {
          auth: { token },
          transports: ['websocket'],
          forceNew: true
        });
        s.on('connect', () => resolve(s));
        s.on('connect_error', reject);
      });
    }

    it('rejects unauthenticated handshakes and enforces auth:refresh identity match', async () => {
      await expect(connectSocket('invalid.jwt.token')).rejects.toThrow();

      clientAlice = await connectSocket(tokenAlice);
      const okRefresh = await new Promise((resolve) => {
        clientAlice.emit('auth:refresh', { token: tokenAlice }, resolve);
      });
      expect(okRefresh.ok).toBe(true);

      const badRefresh = await new Promise((resolve) => {
        clientAlice.emit('auth:refresh', { token: tokenBob }, resolve);
      });
      expect(badRefresh.ok).toBe(false);
    });

    it('delivers idempotent messages with callback ACK and reconciles delivered receipts on reconnect', async () => {
      clientAlice = await connectSocket(tokenAlice);

      // Send while Bob is offline
      const offlineMsgTempId = 'sock-temp-001';
      const ackRes = await new Promise((resolve) => {
        clientAlice.emit('message:send', {
          receiverId: String(bob._id),
          content: 'Real-time Socket message while Bob offline',
          messageType: 'text',
          clientTempId: offlineMsgTempId
        }, resolve);
      });
      expect(ackRes.ok).toBe(true);
      expect(ackRes.message.content).toBe('Real-time Socket message while Bob offline');

      // Resending same clientTempId must deduplicate
      const dupAck = await new Promise((resolve) => {
        clientAlice.emit('message:send', {
          receiverId: String(bob._id),
          content: 'Real-time Socket message while Bob offline',
          messageType: 'text',
          clientTempId: offlineMsgTempId
        }, resolve);
      });
      expect(dupAck.ok).toBe(true);
      expect(dupAck.deduplicated).toBe(true);

      // When Bob connects, bulk delivery notification should fire for Alice
      const bulkDeliveredPromise = new Promise((resolve) => {
        clientAlice.on('messages:delivered:bulk', resolve);
      });
      clientBob = await connectSocket(tokenBob);
      const deliveredPayload = await bulkDeliveredPromise;
      expect(deliveredPayload.deliveredBy).toBe(String(bob._id));
      expect(deliveredPayload.items.map(i => i.messageId)).toContain(ackRes.message._id);
    });

    it('authorizes WebRTC call:request -> call:answer -> call:signal -> call:connected -> call:end, blocks third-party spoofed signalling, and enforces busy state', async () => {
      clientAlice = await connectSocket(tokenAlice);
      clientBob = await connectSocket(tokenBob);
      clientCharlie = await connectSocket(tokenCharlie);

      const incomingPromise = new Promise((resolve) => clientBob.once('call:incoming', resolve));
      const reqAck = await new Promise((resolve) => {
        clientAlice.emit('call:request', {
          receiverId: String(bob._id),
          isVideo: true,
          callerName: 'Alice Sender'
        }, resolve);
      });
      expect(reqAck.ok).toBe(true);
      expect(reqAck.status).toBe('ringing');

      const incoming = await incomingPromise;
      expect(incoming.callId).toBe(reqAck.callId);
      expect(incoming.callerId).toBe(String(alice._id));

      // Charlie tries to inject spoofed SDP signal into Alice<->Bob call -> MUST fail
      const charlieErrPromise = new Promise((resolve) => clientCharlie.once('call:error', resolve));
      let bobReceivedSpoof = false;
      clientBob.on('call:signal', (p) => {
        if (p.fromUserId === String(charlie._id)) bobReceivedSpoof = true;
      });
      clientCharlie.emit('call:signal', {
        callId: reqAck.callId,
        targetId: String(bob._id),
        signal: { type: 'offer', sdp: 'v=0spoof' }
      });
      const spoofErr = await charlieErrPromise;
      expect(spoofErr.message).toMatch(/Unauthorized/i);
      expect(bobReceivedSpoof).toBe(false);

      // Charlie tries to call Bob while Bob is ringing/busy -> busy rejection
      const busyAck = await new Promise((resolve) => {
        clientCharlie.emit('call:request', {
          receiverId: String(bob._id),
          isVideo: false,
          callerName: 'Charlie Outsider'
        }, resolve);
      });
      expect(busyAck.ok).toBe(false);
      expect(busyAck.reason).toBe('busy');

      // Bob answers -> Alice receives call:accepted
      const acceptedPromise = new Promise((resolve) => clientAlice.once('call:accepted', resolve));
      clientBob.emit('call:answer', { callerId: String(alice._id), callId: reqAck.callId });
      const accepted = await acceptedPromise;
      expect(accepted.calleeId).toBe(String(bob._id));

      // Authorized SDP signal exchange succeeds
      const bobSignalPromise = new Promise((resolve) => clientBob.once('call:signal', resolve));
      clientAlice.emit('call:signal', {
        callId: reqAck.callId,
        targetId: String(bob._id),
        signal: { type: 'offer', sdp: 'v=0legit' }
      });
      const relayedSignal = await bobSignalPromise;
      expect(relayedSignal.signal.sdp).toBe('v=0legit');

      // Mark connected & end call -> persisted CallRecord & call-log Message
      clientAlice.emit('call:connected', { callId: reqAck.callId });
      await new Promise(r => setTimeout(r, 80));

      const endedPromise = new Promise((resolve) => clientBob.once('call:ended', resolve));
      clientAlice.emit('call:end', {
        callId: reqAck.callId,
        targetId: String(bob._id),
        reason: 'ended'
      });
      const ended = await endedPromise;
      expect(ended.callId).toBe(reqAck.callId);

      // Allow DB write to complete
      await new Promise(r => setTimeout(r, 100));
      const storedCall = await CallRecord.findOne({ callId: reqAck.callId });
      expect(storedCall.status).toBe('ended');

      const logMsgs = await Message.find({ messageType: 'call-log' });
      expect(logMsgs.length).toBeGreaterThanOrEqual(1);
    });
  });
});
