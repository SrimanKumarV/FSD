const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const User = require('../models/User');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const { app } = require('../server');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-phase3-key-1234567890';
const tok = (u) => jwt.sign({ id: u._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

describe('Project Collaboration Workspace — Phase 3 Boards & Backlog', () => {
  let owner, dev, viewer;
  let ownerTok, devTok, viewerTok;
  let project, sprint;

  beforeAll(async () => { await dbHandler.connect(); });
  afterAll(async () => { await dbHandler.closeDatabase(); });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    [owner, dev, viewer] = await User.create([
      { name: 'Alice Admin', email: 'alice3@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Bob Dev', email: 'bob3@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true },
      { name: 'Dan Viewer', email: 'dan3@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true }
    ]);
    ownerTok = tok(owner);
    devTok = tok(dev);
    viewerTok = tok(viewer);

    const pRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        name: 'Kanban Lab',
        key: 'KNB',
        template: 'kanban',
        visibility: 'private',
        members: [
          { userId: dev._id.toString(), role: 'developer' },
          { userId: viewer._id.toString(), role: 'viewer' }
        ]
      });
    project = pRes.body.project;

    sprint = await WorkspaceSprint.create({
      project: project._id,
      name: 'Sprint Alpha',
      status: 'planned',
      createdBy: owner._id
    });
  });

  test('loads board columns, moves issues with workflow validation & optimistic lock, and rejects viewer moves', async () => {
    const i1 = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'KNB', summary: 'Design board', storyPoints: 3 })).body.issue;
    const i2 = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'KNB', summary: 'Add drag handlers', storyPoints: 5 })).body.issue;

    const boardRes = await request(app).get('/api/projects/KNB/boards').set('Authorization', `Bearer ${ownerTok}`);
    expect(boardRes.status).toBe(200);
    expect(boardRes.body.columns.length).toBe(4);
    expect(boardRes.body.issues.length).toBe(2);

    // Move i1 to in_progress
    const moveRes = await request(app)
      .post('/api/projects/KNB/boards/move')
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ issueId: i1._id, toStatus: 'in_progress', orderedIssueIds: [i2._id, i1._id], expectedVersion: i1.version });
    expect(moveRes.status).toBe(200);
    expect(moveRes.body.issue.status).toBe('in_progress');
    expect(moveRes.body.issue.version).toBe(i1.version + 1);

    // Stale version conflict rejected with 409
    const staleMove = await request(app)
      .post('/api/projects/KNB/boards/move')
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ issueId: i1._id, toStatus: 'in_review', expectedVersion: i1.version });
    expect(staleMove.status).toBe(409);

    // Viewer cannot move
    const viewerMove = await request(app)
      .post('/api/projects/KNB/boards/move')
      .set('Authorization', `Bearer ${viewerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ issueId: i1._id, toStatus: 'done' });
    expect(viewerMove.status).toBe(403);

    // Dev cannot jump todo -> done directly
    const invalidJump = await request(app)
      .post('/api/projects/KNB/boards/move')
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ issueId: i2._id, toStatus: 'done' });
    expect(invalidJump.status).toBe(403);
  });

  test('configures board columns with WIP limits and blocks non-managers', async () => {
    const devBlocked = await request(app)
      .put('/api/projects/KNB/boards/config')
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ columns: [{ id: 'c1', name: 'Open', statusIds: ['todo'] }] });
    expect(devBlocked.status).toBe(403);

    const cfgRes = await request(app)
      .put('/api/projects/KNB/boards/config')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        columns: [
          { id: 'c_todo', name: 'READY', statusIds: ['todo'], wipLimit: 10 },
          { id: 'c_doing', name: 'BUILDING', statusIds: ['in_progress', 'in_review'], wipLimit: 3 },
          { id: 'c_done', name: 'SHIPPED', statusIds: ['done'], wipLimit: null }
        ]
      });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.columns.map(c => c.name)).toEqual(['READY', 'BUILDING', 'SHIPPED']);
    expect(cfgRes.body.columns[1].wipLimit).toBe(3);
  });

  test('organizes backlog, epics progress, drag-to-sprint reordering, and bulk updates', async () => {
    const epic = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'KNB', issueType: 'epic', summary: 'Board Epic' })).body.issue;
    const i1 = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'KNB', summary: 'Backlog 1', epic: epic._id, storyPoints: 3 })).body.issue;
    const i2 = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'KNB', summary: 'Backlog 2', epic: epic._id, storyPoints: 5, status: 'done' })).body.issue;

    // Move i1 into Sprint Alpha and reorder
    const reord = await request(app)
      .post('/api/projects/KNB/backlog/reorder')
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ sprintId: sprint._id, orderedIssueIds: [i1._id] });
    expect(reord.status).toBe(200);

    const bl = await request(app).get('/api/projects/KNB/backlog').set('Authorization', `Bearer ${ownerTok}`);
    expect(bl.status).toBe(200);
    expect(bl.body.sprints[0].issues.map(x => x.key)).toEqual([i1.key]);
    expect(bl.body.sprints[0].committedPoints).toBe(3);
    expect(bl.body.backlog.map(x => x.key)).toEqual([i2.key]);
    expect(bl.body.epics[0].progressPercent).toBe(50);

    // Bulk edit priority & assignee
    const bulk = await request(app)
      .post('/api/projects/KNB/backlog/bulk')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ issueIds: [i1._id, i2._id], updates: { priority: 'highest', assignee: dev._id } });
    expect(bulk.status).toBe(200);
    expect(bulk.body.modifiedCount).toBe(2);

    const check = await WorkspaceIssue.findById(i1._id).lean();
    expect(check.priority).toBe('highest');
    expect(String(check.assignee)).toBe(String(dev._id));
  });
});
