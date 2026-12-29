const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const User = require('../models/User');
const { app } = require('../server');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-phase4-key-1234567890';
const tok = (u) => jwt.sign({ id: u._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

describe('Project Collaboration Workspace — Phase 4 Sprints & Epics', () => {
  let owner, dev;
  let ownerTok, devTok;

  beforeAll(async () => { await dbHandler.connect(); });
  afterAll(async () => { await dbHandler.closeDatabase(); });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    [owner, dev] = await User.create([
      { name: 'Alice Admin', email: 'alice4@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Bob Dev', email: 'bob4@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true }
    ]);
    ownerTok = tok(owner);
    devTok = tok(dev);

    await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        name: 'Scrum Delivery',
        key: 'SCRM',
        template: 'scrum',
        visibility: 'private',
        members: [{ userId: dev._id.toString(), role: 'developer' }]
      });
  });

  test('executes full sprint lifecycle with date/active constraints, scope tracking, history preservation & empty delete rule', async () => {
    const i1 = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'SCRM', summary: 'Story 1', storyPoints: 5, status: 'done' })).body.issue;
    const i2 = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'SCRM', summary: 'Story 2', storyPoints: 3, status: 'in_progress' })).body.issue;

    // Dev cannot create sprint
    const devBlocked = await request(app).post('/api/sprints').set('Authorization', `Bearer ${devTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'SCRM', name: 'Blocked' });
    expect(devBlocked.status).toBe(403);

    const s1 = (await request(app).post('/api/sprints').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({
      projectId: 'SCRM',
      name: 'Sprint 1',
      goal: 'Ship MVP',
      plannedIssueIds: [i1._id, i2._id]
    })).body.sprint;

    const s2 = (await request(app).post('/api/sprints').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({
      projectId: 'SCRM',
      name: 'Sprint 2',
      goal: 'Next batch'
    })).body.sprint;

    // Cannot delete non-empty sprint
    const nonEmptyDel = await request(app).delete(`/api/sprints/${s1._id}`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor');
    expect(nonEmptyDel.status).toBe(400);

    // Cannot start without dates
    const noDates = await request(app).post(`/api/sprints/${s1._id}/start`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({});
    expect(noDates.status).toBe(400);

    const start = new Date();
    const end = new Date(Date.now() + 14 * 86400000);
    const started = await request(app)
      .post(`/api/sprints/${s1._id}/start`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ startDate: start.toISOString(), endDate: end.toISOString() });
    expect(started.status).toBe(200);
    expect(started.body.sprint.status).toBe('active');
    expect(started.body.sprint.metrics.committedPoints).toBe(8);

    // Cannot start second active sprint concurrently
    const secondActive = await request(app)
      .post(`/api/sprints/${s2._id}/start`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ startDate: start.toISOString(), endDate: end.toISOString() });
    expect(secondActive.status).toBe(409);

    // Add scope after start -> i3
    await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'SCRM', summary: 'Scope creep task', sprint: s1._id, storyPoints: 2 });

    const mid = await request(app).get(`/api/sprints/${s1._id}`).set('Authorization', `Bearer ${ownerTok}`);
    expect(mid.body.sprint.metrics.addedAfterStart).toBe(1);

    // Complete Sprint 1 moving unfinished to Sprint 2
    const comp = await request(app)
      .post(`/api/sprints/${s1._id}/complete`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ moveUnfinishedTo: s2._id });
    expect(comp.status).toBe(200);
    expect(comp.body.sprint.status).toBe('completed');
    expect(comp.body.sprint.completedSummary.completedIssues).toBe(1);
    expect(comp.body.sprint.completedSummary.unfinishedIssues).toBe(2);
    expect(comp.body.sprint.completedSummary.movedTo).toBe('Sprint 2');

    // Completed sprint cannot be deleted
    const delCompleted = await request(app).delete(`/api/sprints/${s1._id}`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor');
    expect(delCompleted.status).toBe(400);

    // Developer cannot reopen completed sprint
    const devReopen = await request(app)
      .post(`/api/sprints/${s1._id}/reopen`)
      .set('Authorization', `Bearer ${devTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ targetStatus: 'planned' });
    expect(devReopen.status).toBe(403);

    // Admin CAN mark completed sprint as incomplete (reopen as active) and roll back ALL work + story points together
    const reopened = await request(app)
      .post(`/api/sprints/${s1._id}/reopen`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ targetStatus: 'active', restoreIssues: true });
    expect(reopened.status).toBe(200);
    expect(reopened.body.sprint.status).toBe('active');
    expect(reopened.body.sprint.completedAt).toBeNull();
    expect(reopened.body.sprint.completedSummary).toBeNull();
    expect(reopened.body.restoredIssues).toBe(2);
    expect(reopened.body.sprint.metrics.totalIssues).toBe(3);
    expect(reopened.body.sprint.metrics.committedPoints).toBe(10);
    expect(reopened.body.sprint.metrics.completedPoints).toBe(5);

    const s2AfterRollback = await request(app).get(`/api/sprints/${s2._id}`).set('Authorization', `Bearer ${ownerTok}`);
    expect(s2AfterRollback.body.sprint.metrics.totalIssues).toBe(0);
    expect(s2AfterRollback.body.sprint.metrics.committedPoints).toBe(0);

    // Complete again moving unfinished to BACKLOG, then reopen and verify full rollback from backlog too
    const compBacklog = await request(app)
      .post(`/api/sprints/${s1._id}/complete`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ moveUnfinishedTo: 'backlog' });
    expect(compBacklog.status).toBe(200);
    expect(compBacklog.body.sprint.completedSummary.unfinishedIssues).toBe(2);

    const reopenedFromBacklog = await request(app)
      .post(`/api/sprints/${s1._id}/reopen`)
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ targetStatus: 'active', restoreIssues: true });
    expect(reopenedFromBacklog.status).toBe(200);
    expect(reopenedFromBacklog.body.restoredIssues).toBe(2);
    expect(reopenedFromBacklog.body.sprint.metrics.totalIssues).toBe(3);
    expect(reopenedFromBacklog.body.sprint.metrics.committedPoints).toBe(10);
    expect(reopenedFromBacklog.body.sprint.metrics.completedPoints).toBe(5);

    // Empty planned sprint CAN be deleted
    const s3 = (await request(app).post('/api/sprints').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'SCRM', name: 'Empty Sprint' })).body.sprint;
    const delEmpty = await request(app).delete(`/api/sprints/${s3._id}`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor');
    expect(delEmpty.status).toBe(200);
  });

  test('manages epics, links/unlinks stories, and calculates real progress rollups', async () => {
    const devBlocked = await request(app).post('/api/epics').set('Authorization', `Bearer ${devTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'SCRM', summary: 'No' });
    expect(devBlocked.status).toBe(403);

    const ep = (await request(app).post('/api/epics').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'SCRM', summary: 'Onboarding Flow', priority: 'high' })).body.epic;
    const s1 = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'SCRM', summary: 'Signup UI', storyPoints: 3, status: 'done' })).body.issue;
    const s2 = (await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'SCRM', summary: 'Verify email', storyPoints: 2 })).body.issue;

    await request(app).post(`/api/epics/${ep._id}/issues`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ issueIds: [s1._id, s2._id] });

    const list1 = await request(app).get('/api/epics?projectId=SCRM').set('Authorization', `Bearer ${ownerTok}`);
    expect(list1.status).toBe(200);
    expect(list1.body.epics[0].metrics.totalIssues).toBe(2);
    expect(list1.body.epics[0].metrics.completedIssues).toBe(1);
    expect(list1.body.epics[0].metrics.progressPercent).toBe(50);

    await request(app).delete(`/api/epics/${ep._id}/issues/${s2._id}`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor');
    const list2 = await request(app).get('/api/epics?projectId=SCRM').set('Authorization', `Bearer ${ownerTok}`);
    expect(list2.body.epics[0].metrics.totalIssues).toBe(1);
    expect(list2.body.epics[0].metrics.progressPercent).toBe(100);
  });
});
