const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const { app } = require('../server');
const User = require('../models/User');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceAutomationLog = require('../models/WorkspaceAutomationLog');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-phase9-key-1234567890';
const tok = (u) => jwt.sign({ id: u._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
const hdr = (token) => ({ Authorization: `Bearer ${token}`, 'x-mobile-app': 'capacitor' });

describe('Workspace Phase 9 — Declarative Automation Engine & RBAC', () => {
  let owner;
  let dev;
  let ownerTok;
  let devTok;
  let projKey;

  beforeAll(async () => { await dbHandler.connect(); });
  afterAll(async () => { await dbHandler.closeDatabase(); });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    [owner, dev] = await User.create([
      { name: 'Alice Admin', email: 'alice.p9@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Bob Dev', email: 'bob.p9@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true }
    ]);
    ownerTok = tok(owner);
    devTok = tok(dev);

    const pRes = await request(app).post('/api/projects/workspace').set(hdr(ownerTok)).send({
      name: 'Auto Engine',
      key: 'AUT',
      template: 'scrum',
      visibility: 'private',
      members: [{ userId: dev._id.toString(), role: 'developer' }]
    });
    projKey = pRes.body.project.key;
  });

  test('enforces admin-only RBAC on rule seeding/creation and runs all 5 starter rules idempotently', async () => {
    const devSeed = await request(app).post('/api/automation/seed-defaults').set(hdr(devTok)).send({ projectId: projKey });
    expect(devSeed.status).toBe(403);

    const seeded = await request(app).post('/api/automation/seed-defaults').set(hdr(ownerTok)).send({ projectId: projKey });
    expect(seeded.status).toBe(200);
    expect(seeded.body.created).toBe(5);

    // Seeding again is idempotent (creates 0 duplicates)
    const seededAgain = await request(app).post('/api/automation/seed-defaults').set(hdr(ownerTok)).send({ projectId: projKey });
    expect(seededAgain.body.created).toBe(0);
    expect(seededAgain.body.total).toBe(5);

    // Rule 1: HIGH priority issue triggers notify_lead
    const epicRes = await request(app).post('/api/epics').set(hdr(ownerTok)).send({ projectId: projKey, summary: 'Core Epic' });
    const epicId = epicRes.body.epic._id;
    const epicKey = epicRes.body.epic.key;

    const iRes = await request(app).post('/api/issues').set(hdr(ownerTok)).send({
      projectId: projKey,
      summary: 'High priority outage',
      priority: 'high',
      epic: epicId,
      assignee: dev._id.toString(),
      dueDate: new Date(Date.now() - 86400000 * 2).toISOString()
    });
    const issueKey = iRes.body.issue.key;

    // Rule 3: Overdue check (running twice same day must remain idempotent!)
    const od1 = await request(app).post('/api/automation/run-overdue').set(hdr(ownerTok)).send({ projectId: projKey });
    expect(od1.status).toBe(200);
    expect(od1.body.overdueCount).toBe(1);
    expect(od1.body.rulesExecuted).toBe(1);
    const od2 = await request(app).post('/api/automation/run-overdue').set(hdr(ownerTok)).send({ projectId: projKey });
    expect(od2.body.rulesExecuted).toBe(0);

    // Rule 2 & Rule 4: Moving child issue to DONE sets resolution AND flags epic ready-for-review (never auto-closes!)
    await request(app).post(`/api/issues/${issueKey}/transitions`).set(hdr(ownerTok)).send({ status: 'in_progress' });
    await request(app).post(`/api/issues/${issueKey}/transitions`).set(hdr(ownerTok)).send({ status: 'done' });

    const epicAfter = await WorkspaceIssue.findOne({ key: epicKey }).lean();
    expect(epicAfter.statusCategory).not.toBe('done');
    expect(epicAfter.labels).toContain('ready-for-review');

    // Rule 5: Completing sprint logs automatic summary
    const sRes = await request(app).post('/api/sprints').set(hdr(ownerTok)).send({
      projectId: projKey,
      name: 'Auto Sprint',
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 86400000 * 7).toISOString()
    });
    await request(app).post(`/api/sprints/${sRes.body.sprint._id}/start`).set(hdr(ownerTok)).send({});
    await request(app).post(`/api/sprints/${sRes.body.sprint._id}/complete`).set(hdr(ownerTok)).send({ moveUnfinishedTo: 'backlog' });

    const logsRes = await request(app).get(`/api/automation/logs?projectId=${projKey}`).set(hdr(devTok));
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.logs.some(l => l.trigger === 'sprint_completed' && l.status === 'success')).toBe(true);
    expect(logsRes.body.logs.some(l => l.trigger === 'epic_children_completed' && l.status === 'success')).toBe(true);

    const logCount = await WorkspaceAutomationLog.countDocuments({ status: 'failed' });
    expect(logCount).toBe(0);
  });
});
