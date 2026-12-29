const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const { app, io } = require('../server');
const User = require('../models/User');
const {
  setWorkspaceIo,
  extractMentionTokens,
  resolveMentionedMembers,
  projectRoomName
} = require('../utils/workspaceRealtime');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-phase8-key-1234567890';
const tok = (u) => jwt.sign({ id: u._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
const hdr = (token) => ({ Authorization: `Bearer ${token}`, 'x-mobile-app': 'capacitor' });

describe('Workspace Phase 8 — Real-Time Events, Room Auth & @Mentions', () => {
  let owner;
  let member;
  let outsider;
  let ownerTok;
  let proj;
  let emitted;

  beforeAll(async () => { await dbHandler.connect(); });
  afterAll(async () => {
    setWorkspaceIo(io);
    await dbHandler.closeDatabase();
  });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    emitted = [];

    const mockIo = {
      to: (room) => ({
        emit: (event, payload) => {
          emitted.push({ room, event, payload });
        }
      })
    };
    setWorkspaceIo(mockIo);

    [owner, member, outsider] = await User.create([
      { name: 'Alice Owner', email: 'alice.p8@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Bob Builder', email: 'bob.p8@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true },
      { name: 'Eve Outsider', email: 'eve.p8@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true }
    ]);
    ownerTok = tok(owner);

    const pRes = await request(app).post('/api/projects/workspace').set(hdr(ownerTok)).send({
      name: 'Realtime Hub',
      key: 'RTH',
      template: 'scrum',
      visibility: 'private',
      members: [{ userId: member._id.toString(), role: 'developer' }]
    });
    proj = pRes.body.project;
    emitted = [];
  });

  test('extracts @mentions and resolves strictly against active project members (excluding outsiders)', async () => {
    const tokens = extractMentionTokens('Hey @bob, cc @"Alice Owner" and @eve.p8@example.com');
    expect(tokens).toEqual(expect.arrayContaining(['bob', 'alice owner', 'eve.p8']));

    const resolved = await resolveMentionedMembers(
      'Hey @bob and @eve please check this',
      proj._id,
      owner._id
    );
    expect(resolved).toHaveLength(1);
    expect(String(resolved[0]._id)).toBe(String(member._id));
  });

  test('emits room-targeted Socket.IO events for issue, comment/@mention, board, sprint, and member lifecycle', async () => {
    const room = projectRoomName(proj._id);

    // Issue create + assign
    const iRes = await request(app).post('/api/issues').set(hdr(ownerTok)).send({
      projectId: proj.key,
      summary: 'Live board sync task',
      assignee: member._id.toString()
    });
    expect(iRes.status).toBe(201);
    const issue = iRes.body.issue;

    expect(emitted.some(e => e.room === room && e.event === 'issue:created' && e.payload.issueKey === issue.key)).toBe(true);
    expect(emitted.some(e => e.room === room && e.event === 'issue:assigned' && e.payload.assigneeId === String(member._id))).toBe(true);
    expect(emitted.some(e => e.room === room && e.event === 'project:activityUpdated')).toBe(true);

    // Comment with @mention emits both room event and personal user mention event (never to outsider)
    const cRes = await request(app).post(`/api/issues/${issue.key}/comments`).set(hdr(ownerTok)).send({
      body: 'Ready for testing @bob and @eve'
    });
    expect(cRes.status).toBe(201);
    expect(cRes.body.comment.mentions).toHaveLength(1);
    expect(String(cRes.body.comment.mentions[0]._id)).toBe(String(member._id));
    expect(emitted.some(e => e.room === room && e.event === 'issue:commentAdded')).toBe(true);
    expect(emitted.some(e => e.room === String(member._id) && e.event === 'issue:mentioned' && e.payload.issueKey === issue.key)).toBe(true);
    expect(emitted.some(e => e.room === String(outsider._id) && e.event === 'issue:mentioned')).toBe(false);

    // Board move emits board:updated + issue:statusChanged
    const moveRes = await request(app).post(`/api/projects/${proj.key}/boards/move`).set(hdr(ownerTok)).send({
      issueId: issue._id,
      toStatus: 'in_progress'
    });
    expect(moveRes.status).toBe(200);
    expect(emitted.some(e => e.room === room && e.event === 'board:updated')).toBe(true);
    expect(emitted.some(e => e.room === room && e.event === 'issue:statusChanged')).toBe(true);

    // Sprint create -> start -> complete
    const sRes = await request(app).post('/api/sprints').set(hdr(ownerTok)).send({
      projectId: proj.key,
      name: 'Live Sprint',
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 86400000 * 7).toISOString()
    });
    expect(sRes.status).toBe(201);
    await request(app).post(`/api/sprints/${sRes.body.sprint._id}/start`).set(hdr(ownerTok)).send({});
    await request(app).post(`/api/sprints/${sRes.body.sprint._id}/complete`).set(hdr(ownerTok)).send({ moveUnfinishedTo: 'backlog' });
    expect(emitted.some(e => e.room === room && e.event === 'sprint:created')).toBe(true);
    expect(emitted.some(e => e.room === room && e.event === 'sprint:started')).toBe(true);
    expect(emitted.some(e => e.room === room && e.event === 'sprint:completed')).toBe(true);

    // Member added emits project:memberAdded
    const mRes = await request(app).post(`/api/projects/${proj.key}/members`).set(hdr(ownerTok)).send({
      userId: outsider._id.toString(),
      role: 'viewer'
    });
    expect(mRes.status).toBe(201);
    expect(emitted.some(e => e.room === room && e.event === 'project:memberAdded' && e.payload.memberUserId === String(outsider._id))).toBe(true);
  });
});
