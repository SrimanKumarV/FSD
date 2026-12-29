const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const User = require('../models/User');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceComment = require('../models/WorkspaceComment');
const { app } = require('../server');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-phase2-key-1234567890';

const tokenFor = (user) => jwt.sign({ id: user._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

describe('Project Collaboration Workspace — Phase 2 Issue Engine API & RBAC', () => {
  let owner, dev, contributor, viewer, outsider;
  let ownerTok, devTok, contribTok, viewerTok, outsiderTok;
  let project, targetProject;

  beforeAll(async () => {
    await dbHandler.connect();
  });

  afterAll(async () => {
    await dbHandler.closeDatabase();
  });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    [owner, dev, contributor, viewer, outsider] = await User.create([
      { name: 'Alice Admin', email: 'alice2@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Bob Dev', email: 'bob2@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true },
      { name: 'Cara Contrib', email: 'cara2@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Dan Viewer', email: 'dan2@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Eve Outsider', email: 'eve2@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true }
    ]);

    ownerTok = tokenFor(owner);
    devTok = tokenFor(dev);
    contribTok = tokenFor(contributor);
    viewerTok = tokenFor(viewer);
    outsiderTok = tokenFor(outsider);

    const pRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        name: 'Alumnex Core',
        key: 'ALUM',
        template: 'scrum',
        visibility: 'private',
        members: [
          { userId: dev._id.toString(), role: 'developer' },
          { userId: contributor._id.toString(), role: 'contributor' },
          { userId: viewer._id.toString(), role: 'viewer' }
        ]
      });
    project = pRes.body.project;

    const p2Res = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ name: 'Target Ops', key: 'TGT', template: 'kanban', visibility: 'private' });
    targetProject = p2Res.body.project;
  });

  test('allocates sequential unique keys, supports hierarchy, and rejects circular parents', async () => {
    const epicRes = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ projectId: project._id, issueType: 'epic', summary: 'Auth Hardening Epic', priority: 'high' });
    expect(epicRes.status).toBe(201);
    expect(epicRes.body.issue.key).toBe('ALUM-1');

    const storyRes = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        projectId: 'ALUM',
        issueType: 'story',
        summary: 'Add TOTP recovery codes',
        epic: epicRes.body.issue._id,
        assignee: dev._id.toString(),
        storyPoints: 5,
        originalEstimateMinutes: 240,
        labels: ['security', 'auth']
      });
    expect(storyRes.status).toBe(201);
    expect(storyRes.body.issue.key).toBe('ALUM-2');

    const subRes = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${contribTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        projectId: 'ALUM',
        issueType: 'subtask',
        summary: 'Write unit tests',
        parent: storyRes.body.issue._id
      });
    expect(subRes.status).toBe(201);
    expect(subRes.body.issue.key).toBe('ALUM-3');

    // Circular parent rejected (story -> child subtask)
    const cycleRes = await request(app)
      .put(`/api/issues/${storyRes.body.issue._id}`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ parent: subRes.body.issue._id });
    expect(cycleRes.status).toBe(400);

    // Filter issues
    const filtered = await request(app)
      .get('/api/issues?projectId=ALUM&assignee=me&priority=medium&label=security')
      .set('Authorization', `Bearer ${devTok}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.issues.map(i => i.key)).toEqual(['ALUM-2']);

    // Viewer cannot create issue
    const viewerCreate = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${viewerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ projectId: 'ALUM', summary: 'Should fail' });
    expect(viewerCreate.status).toBe(403);

    // Outsider cannot read private project issues
    const outsiderRead = await request(app)
      .get(`/api/issues/ALUM-2`)
      .set('Authorization', `Bearer ${outsiderTok}`);
    expect(outsiderRead.status).toBe(403);
  });

  test('enforces workflow transition permissions, history, optimistic locking, and resolution', async () => {
    const createRes = await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${contribTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ projectId: 'ALUM', summary: 'Build issue detail panel', issueType: 'task' });
    const issue = createRes.body.issue;

    // Contributor cannot jump directly from todo -> done (admin/manager only)
    const blockedJump = await request(app)
      .post(`/api/issues/${issue.key}/transitions`)
      .set('Authorization', `Bearer ${contribTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ status: 'done' });
    expect(blockedJump.status).toBe(403);

    // Valid transition todo -> in_progress
    const prog = await request(app)
      .post(`/api/issues/${issue.key}/transitions`)
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ status: 'in_progress', comment: 'Starting work' });
    expect(prog.status).toBe(200);
    expect(prog.body.issue.status).toBe('in_progress');
    expect(prog.body.issue.transitionHistory.length).toBe(2);

    // Stale expectedVersion rejected with 409
    const stale = await request(app)
      .put(`/api/issues/${issue.key}`)
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ summary: 'Stale edit', expectedVersion: 1 });
    expect(stale.status).toBe(409);

    // Move in_progress -> done records resolution + resolvedAt
    const done = await request(app)
      .post(`/api/issues/${issue.key}/transitions`)
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ status: 'done', resolution: 'Fixed' });
    expect(done.status).toBe(200);
    expect(done.body.issue.statusCategory).toBe('done');
    expect(done.body.issue.resolution).toBe('Fixed');
    expect(done.body.issue.resolvedAt).toBeTruthy();

    // Real ProjectOverview updates immediately!
    const ov = await request(app)
      .get('/api/projects/ALUM/overview')
      .set('Authorization', `Bearer ${ownerTok}`);
    expect(ov.body.overview.metrics.totalIssues).toBe(1);
    expect(ov.body.overview.metrics.completedIssues).toBe(1);
    expect(ov.body.overview.metrics.completionPercent).toBe(100);
  });

  test('manages symmetric links, blocks circular dependencies, attachments, watch & worklogs', async () => {
    const a = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'ALUM', summary: 'Issue A', originalEstimateMinutes: 120 })).body.issue;
    const b = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'ALUM', summary: 'Issue B' })).body.issue;
    const c = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'ALUM', summary: 'Issue C' })).body.issue;

    // A blocks B
    const linkAB = await request(app)
      .post(`/api/issues/${a.key}/links`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ type: 'blocks', targetKey: b.key });
    expect(linkAB.status).toBe(201);

    // Check inverse on B
    const bDetail = await request(app).get(`/api/issues/${b.key}`).set('Authorization', `Bearer ${ownerTok}`);
    expect(bDetail.body.issue.links[0].type).toBe('is_blocked_by');
    expect(bDetail.body.issue.links[0].target.key).toBe(a.key);

    // B blocks C
    await request(app).post(`/api/issues/${b.key}/links`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ type: 'blocks', targetKey: c.key });

    // C blocks A -> circular dependency rejected!
    const cycle = await request(app)
      .post(`/api/issues/${c.key}/links`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ type: 'blocks', targetKey: a.key });
    expect(cycle.status).toBe(400);

    // Remove link removes inverse too
    const linkId = linkAB.body.issue.links[0]._id;
    await request(app).delete(`/api/issues/${a.key}/links/${linkId}`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor');
    const bAfter = await request(app).get(`/api/issues/${b.key}`).set('Authorization', `Bearer ${ownerTok}`);
    expect(bAfter.body.issue.links.some(l => l.type === 'is_blocked_by')).toBe(false);

    // Reject javascript: attachment URL
    const badAtt = await request(app)
      .post(`/api/issues/${a.key}/attachments`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ url: 'javascript:alert(1)', fileName: 'evil.pdf' });
    expect(badAtt.status).toBe(400);

    // Accept valid https attachment URL
    const goodAtt = await request(app)
      .post(`/api/issues/${a.key}/attachments`)
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ url: 'https://res.cloudinary.com/demo/image/upload/spec.png', fileName: 'spec.png', fileSize: 12000, mimeType: 'image/png' });
    expect(goodAtt.status).toBe(201);
    expect(goodAtt.body.issue.attachments.length).toBe(1);

    // Worklog updates spent and remaining minutes
    const wlRes = await request(app)
      .post(`/api/issues/${a.key}/worklogs`)
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ timeSpentMinutes: 45, description: 'API schema work' });
    expect(wlRes.status).toBe(201);
    expect(wlRes.body.issue.timeSpentMinutes).toBe(45);
    expect(wlRes.body.issue.remainingEstimateMinutes).toBe(75);

    // Watch toggle
    const watchOn = await request(app).post(`/api/issues/${a.key}/watch`).set('Authorization', `Bearer ${viewerTok}`).set('x-mobile-app', 'capacitor');
    expect(watchOn.body.watching).toBe(true);
    expect(watchOn.body.watcherCount).toBe(2);
  });

  test('supports comments, replies, clone, cross-project move, and cascading delete cleanup', async () => {
    const issue = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'ALUM', summary: 'Portable task' })).body.issue;

    // Viewer cannot comment
    const viewerCmt = await request(app)
      .post(`/api/issues/${issue.key}/comments`)
      .set('Authorization', `Bearer ${viewerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ body: 'Blocked' });
    expect(viewerCmt.status).toBe(403);

    // Comment & reply
    const c1 = await request(app)
      .post(`/api/issues/${issue.key}/comments`)
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ body: 'Initial review comment' });
    expect(c1.status).toBe(201);

    const c2 = await request(app)
      .post(`/api/issues/${issue.key}/comments`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ body: 'Replying here', parentComment: c1.body.comment._id });
    expect(c2.status).toBe(201);

    // Clone issue
    const cloned = await request(app)
      .post(`/api/issues/${issue.key}/clone`)
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({});
    expect(cloned.status).toBe(201);
    expect(cloned.body.issue.key).toBe('ALUM-2');

    // Move original to target project -> new key TGT-1
    const moved = await request(app)
      .post(`/api/issues/${issue.key}/move`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ targetProjectId: targetProject._id });
    expect(moved.status).toBe(200);
    expect(moved.body.issue.key).toBe('TGT-1');
    expect(await WorkspaceComment.countDocuments({ issue: issue._id, project: targetProject._id })).toBe(2);

    // Delete moved issue cleans up comments and peer links
    const del = await request(app)
      .delete('/api/issues/TGT-1')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor');
    expect(del.status).toBe(200);
    expect(await WorkspaceComment.countDocuments({ issue: issue._id })).toBe(0);
    const cloneAfter = await WorkspaceIssue.findById(cloned.body.issue._id).lean();
    expect(cloneAfter.links.length).toBe(0);
  });
});
