const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const { app } = require('../server');
const User = require('../models/User');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-phase7-key-1234567890';
const tok = (u) => jwt.sign({ id: u._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
const hdr = (token) => ({ Authorization: `Bearer ${token}`, 'x-mobile-app': 'capacitor' });

describe('Workspace Phase 7 — Dashboards, 11 Reports & Derived Calendar', () => {
  let owner;
  let member;
  let outsider;
  let ownerTok;
  let memberTok;
  let outsiderTok;
  let projKey;
  let sprintId;

  beforeAll(async () => { await dbHandler.connect(); });
  afterAll(async () => { await dbHandler.closeDatabase(); });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    [owner, member, outsider] = await User.create([
      { name: 'Alice Owner', email: 'alice.p7@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Bob Dev', email: 'bob.p7@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true },
      { name: 'Eve Outsider', email: 'eve.p7@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true }
    ]);
    ownerTok = tok(owner);
    memberTok = tok(member);
    outsiderTok = tok(outsider);

    const pRes = await request(app).post('/api/projects/workspace').set(hdr(ownerTok)).send({
      name: 'Analytics Hub',
      key: 'ANL',
      template: 'scrum',
      visibility: 'private',
      targetDate: new Date(Date.now() + 86400000 * 14).toISOString(),
      members: [{ userId: member._id.toString(), role: 'developer' }]
    });
    projKey = pRes.body.project.key;

    const epicRes = await request(app).post('/api/epics').set(hdr(ownerTok)).send({
      projectId: projKey,
      summary: 'Metrics Epic'
    });
    const epicId = epicRes.body.epic._id;

    const sRes = await request(app).post('/api/sprints').set(hdr(ownerTok)).send({
      projectId: projKey,
      name: 'Sprint Alpha',
      startDate: new Date(Date.now() - 86400000 * 5).toISOString(),
      endDate: new Date(Date.now() + 86400000 * 5).toISOString()
    });
    sprintId = sRes.body.sprint._id;

    await request(app).post('/api/releases').set(hdr(ownerTok)).send({
      projectId: projKey,
      name: 'v1.0',
      releaseDate: new Date(Date.now() + 86400000 * 7).toISOString()
    });

    const i1 = await request(app).post('/api/issues').set(hdr(ownerTok)).send({
      projectId: projKey,
      summary: 'Done story',
      issueType: 'story',
      priority: 'high',
      storyPoints: 5,
      assignee: member._id.toString(),
      epic: epicId,
      sprint: sprintId,
      fixVersions: ['v1.0'],
      dueDate: new Date(Date.now() + 86400000 * 2).toISOString()
    });
    await request(app).post(`/api/issues/${i1.body.issue.key}/transitions`).set(hdr(ownerTok)).send({ status: 'in_progress' });
    await request(app).post(`/api/issues/${i1.body.issue.key}/transitions`).set(hdr(ownerTok)).send({ status: 'done' });

    await request(app).post('/api/issues').set(hdr(ownerTok)).send({
      projectId: projKey,
      summary: 'Open overdue bug',
      issueType: 'bug',
      priority: 'highest',
      storyPoints: 3,
      assignee: owner._id.toString(),
      epic: epicId,
      sprint: sprintId,
      fixVersions: ['v1.0'],
      dueDate: new Date(Date.now() - 86400000 * 2).toISOString()
    });

    await request(app).post(`/api/sprints/${sprintId}/start`).set(hdr(ownerTok)).send({});
  });

  test('computes all 11 real MongoDB aggregation reports and enforces project RBAC', async () => {
    const catalog = await request(app).get('/api/reports/catalog').set(hdr(ownerTok));
    expect(catalog.status).toBe(200);
    expect(catalog.body.reports).toHaveLength(11);

    const denied = await request(app).get(`/api/reports/${projKey}/velocity`).set(hdr(outsiderTok));
    expect(denied.status).toBe(403);

    const badType = await request(app).get(`/api/reports/${projKey}/fake_report`).set(hdr(ownerTok));
    expect(badType.status).toBe(400);

    for (const rType of catalog.body.reports) {
      const res = await request(app)
        .get(`/api/reports/${projKey}/${rType}?sprintId=${sprintId}`)
        .set(hdr(memberTok));
      expect(res.status).toBe(200);
      expect(res.body.reportType).toBe(rType);
      expect(res.body.data).toBeTruthy();
    }

    const comp = await request(app).get(`/api/reports/${projKey}/project_completion`).set(hdr(ownerTok));
    expect(comp.body.data.summary.totalIssues).toBe(3); // epic + 2 issues
    expect(comp.body.data.summary.completedIssues).toBe(1);
    expect(comp.body.data.summary.overdueIssues).toBe(1);

    const workload = await request(app).get(`/api/reports/${projKey}/workload`).set(hdr(ownerTok));
    expect(workload.body.data.series.length).toBeGreaterThanOrEqual(2);
  });

  test('creates, hydrates, updates, and enforces RBAC on customizable dashboards', async () => {
    const created = await request(app).post('/api/dashboards').set(hdr(ownerTok)).send({
      name: 'Exec Overview',
      projectId: projKey,
      visibility: 'project',
      isDefault: true
    });
    expect(created.status).toBe(201);
    const dashId = created.body.dashboard._id;

    // Member can view & hydrate project-scoped dashboard, cannot edit/delete
    const view = await request(app).get(`/api/dashboards/${dashId}`).set(hdr(memberTok));
    expect(view.status).toBe(200);
    expect(view.body.widgetData.issue_statistics.total).toBe(3);
    expect(view.body.widgetData.sprint_progress[0].name).toBe('Sprint Alpha');

    const outsiderView = await request(app).get(`/api/dashboards/${dashId}`).set(hdr(outsiderTok));
    expect(outsiderView.status).toBe(403);

    const memberEdit = await request(app).put(`/api/dashboards/${dashId}`).set(hdr(memberTok)).send({ name: 'Nope' });
    expect(memberEdit.status).toBe(403);

    // Owner adds widgets (including overdue_issues, epic_progress, release_progress) and resizes
    const upd = await request(app).put(`/api/dashboards/${dashId}`).set(hdr(ownerTok)).send({
      widgets: [
        { id: 'w1', type: 'overdue_issues', title: 'Overdue', size: 'lg' },
        { id: 'w2', type: 'epic_progress', title: 'Epics', size: 'sm' },
        { id: 'w3', type: 'release_progress', title: 'Releases', size: 'full' }
      ]
    });
    expect(upd.status).toBe(200);
    expect(upd.body.dashboard.widgets).toHaveLength(3);

    const hydrated = await request(app).get(`/api/dashboards/${dashId}`).set(hdr(ownerTok));
    expect(hydrated.body.widgetData.overdue_issues).toHaveLength(1);
    expect(hydrated.body.widgetData.epic_progress).toHaveLength(1);
    expect(hydrated.body.widgetData.release_progress).toHaveLength(1);

    const del = await request(app).delete(`/api/dashboards/${dashId}`).set(hdr(ownerTok));
    expect(del.status).toBe(200);
  });

  test('derives project calendar events directly from issues, sprints, releases, and target date', async () => {
    const denied = await request(app).get(`/api/projects/${projKey}/calendar`).set(hdr(outsiderTok));
    expect(denied.status).toBe(403);

    const res = await request(app).get(`/api/projects/${projKey}/calendar`).set(hdr(memberTok));
    expect(res.status).toBe(200);
    const kinds = new Set(res.body.events.map(e => e.kind));
    expect(kinds.has('issue')).toBe(true);
    expect(kinds.has('sprint')).toBe(true);
    expect(kinds.has('release')).toBe(true);
    expect(kinds.has('milestone')).toBe(true);
  });
});

