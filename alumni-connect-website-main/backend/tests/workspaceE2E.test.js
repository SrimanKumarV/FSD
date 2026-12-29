const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const { app } = require('../server');
const User = require('../models/User');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-e2e-key-1234567890';
const tok = (u) => jwt.sign({ id: u._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
const hdr = (token) => ({ Authorization: `Bearer ${token}`, 'x-mobile-app': 'capacitor' });

describe('Workspace Full E2E Lifecycle Journey (11 steps)', () => {
  let lead;
  let dev;
  let leadTok;
  let devTok;

  beforeAll(async () => { await dbHandler.connect(); });
  afterAll(async () => { await dbHandler.closeDatabase(); });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    [lead, dev] = await User.create([
      { name: 'Alice Lead', email: 'alice.e2e@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Bob Engineer', email: 'bob.e2e@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true }
    ]);
    leadTok = tok(lead);
    devTok = tok(dev);
  });

  test('executes full Jira-style delivery flow from project creation to sprint report', async () => {
    // 1. Create a project
    const pRes = await request(app).post('/api/projects/workspace').set(hdr(leadTok)).send({
      name: 'Enterprise Delivery',
      key: 'ENT',
      template: 'scrum',
      visibility: 'private'
    });
    expect(pRes.status).toBe(201);
    const projectKey = pRes.body.project.key;

    // 2. Add project members
    const memRes = await request(app).post(`/api/projects/${projectKey}/members`).set(hdr(leadTok)).send({
      userId: dev._id.toString(),
      role: 'developer'
    });
    expect(memRes.status).toBe(201);

    // 3. Create an epic
    const epicRes = await request(app).post('/api/epics').set(hdr(leadTok)).send({
      projectId: projectKey,
      summary: 'Q1 Platform Reliability'
    });
    expect(epicRes.status).toBe(201);
    const epicId = epicRes.body.epic._id;

    // 4 & 5. Create stories and assign them
    const s1 = await request(app).post('/api/issues').set(hdr(leadTok)).send({
      projectId: projectKey,
      summary: 'Add health readiness checks',
      issueType: 'story',
      priority: 'high',
      storyPoints: 5,
      epic: epicId,
      assignee: dev._id.toString()
    });
    const s2 = await request(app).post('/api/issues').set(hdr(leadTok)).send({
      projectId: projectKey,
      summary: 'Harden CSP headers',
      issueType: 'story',
      priority: 'medium',
      storyPoints: 3,
      epic: epicId,
      assignee: dev._id.toString()
    });
    expect(s1.status).toBe(201);
    expect(s2.status).toBe(201);

    // 6. Create sprint and add stories
    const spRes = await request(app).post('/api/sprints').set(hdr(leadTok)).send({
      projectId: projectKey,
      name: 'Sprint 1',
      goal: 'Ship core reliability',
      startDate: new Date(Date.now() - 86400000 * 3).toISOString(),
      endDate: new Date(Date.now() + 86400000 * 4).toISOString(),
      plannedIssueIds: [s1.body.issue._id, s2.body.issue._id]
    });
    expect(spRes.status).toBe(201);
    const sprintId = spRes.body.sprint._id;

    // 7. Start sprint
    const startRes = await request(app).post(`/api/sprints/${sprintId}/start`).set(hdr(leadTok)).send({});
    expect(startRes.status).toBe(200);
    expect(startRes.body.sprint.status).toBe('active');
    expect(startRes.body.sprint.metrics.committedPoints).toBe(8);

    // 8. Move story 1 across board columns to DONE
    const m1 = await request(app).post(`/api/projects/${projectKey}/boards/move`).set(hdr(devTok)).send({
      issueId: s1.body.issue._id,
      toStatus: 'in_progress'
    });
    expect(m1.status).toBe(200);
    const m2 = await request(app).post(`/api/projects/${projectKey}/boards/move`).set(hdr(devTok)).send({
      issueId: s1.body.issue._id,
      toStatus: 'done'
    });
    expect(m2.status).toBe(200);

    // 9. Add comment with @mention
    const cRes = await request(app).post(`/api/issues/${s1.body.issue.key}/comments`).set(hdr(devTok)).send({
      body: 'Completed and verified! Ready for review @alice'
    });
    expect(cRes.status).toBe(201);
    expect(cRes.body.comment.mentions).toHaveLength(1);

    // 10. Complete sprint (move unfinished story 2 back to backlog)
    const compRes = await request(app).post(`/api/sprints/${sprintId}/complete`).set(hdr(leadTok)).send({
      moveUnfinishedTo: 'backlog'
    });
    expect(compRes.status).toBe(200);
    expect(compRes.body.sprint.status).toBe('completed');
    expect(compRes.body.sprint.completedSummary.completedPoints).toBe(5);
    expect(compRes.body.sprint.completedSummary.unfinishedIssues).toBe(1);

    // 11. Generate sprint & project reports
    const [burndown, velocity, completion] = await Promise.all([
      request(app).get(`/api/reports/${projectKey}/burndown?sprintId=${sprintId}`).set(hdr(leadTok)),
      request(app).get(`/api/reports/${projectKey}/velocity`).set(hdr(leadTok)),
      request(app).get(`/api/reports/${projectKey}/project_completion`).set(hdr(leadTok))
    ]);
    expect(burndown.status).toBe(200);
    expect(burndown.body.data.summary.completed).toBe(5);
    expect(velocity.status).toBe(200);
    expect(velocity.body.data.series[0].completed).toBe(5);
    expect(completion.status).toBe(200);
    expect(completion.body.data.summary.completedIssues).toBe(1);
    expect(completion.body.data.summary.totalIssues).toBe(3); // epic + 2 stories
  });
});
