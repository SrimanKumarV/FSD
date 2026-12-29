const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const { app } = require('../server');
const User = require('../models/User');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const { parseJql, QuerySyntaxError } = require('../utils/workspaceQueryParser');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-phase6-key-1234567890';
const makeToken = (user) =>
  jwt.sign({ id: user._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

const authHeaders = (token) => ({
  Authorization: `Bearer ${token}`,
  'x-mobile-app': 'capacitor'
});

describe('Workspace Phase 6 — JQL Parser, Saved Filters & Workflow Engine', () => {
  let adminUser;
  let devUser;
  let outsiderUser;
  let adminToken;
  let devToken;
  let outsiderToken;
  let mainKey;
  let privateKey;

  beforeAll(async () => { await dbHandler.connect(); });
  afterAll(async () => { await dbHandler.closeDatabase(); });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    [adminUser, devUser, outsiderUser] = await User.create([
      { name: 'Alice Admin', email: 'alice.p6@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Bob Dev', email: 'bob.p6@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true },
      { name: 'Eve Outsider', email: 'eve.p6@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true }
    ]);

    adminToken = makeToken(adminUser);
    devToken = makeToken(devUser);
    outsiderToken = makeToken(outsiderUser);

    const pMain = await request(app)
      .post('/api/projects/workspace')
      .set(authHeaders(adminToken))
      .send({ name: 'Alpha Search', key: 'ALPH', template: 'scrum', visibility: 'team' });
    mainKey = pMain.body.project.key;

    await request(app)
      .post(`/api/projects/${mainKey}/members`)
      .set(authHeaders(adminToken))
      .send({ userId: devUser._id.toString(), role: 'developer' });

    const pPriv = await request(app)
      .post('/api/projects/workspace')
      .set(authHeaders(adminToken))
      .send({ name: 'Secret Vault', key: 'SECR', template: 'kanban', visibility: 'private' });
    privateKey = pPriv.body.project.key;

    // Seed diverse issues
    await request(app).post('/api/issues').set(authHeaders(adminToken)).send({
      projectId: mainKey,
      summary: 'Low priority docs',
      issueType: 'task',
      priority: 'low',
      assignee: devUser._id.toString(),
      labels: ['docs']
    });
    const iHigh = await request(app).post('/api/issues').set(authHeaders(adminToken)).send({
      projectId: mainKey,
      summary: 'Highest critical auth fix',
      issueType: 'bug',
      priority: 'highest',
      assignee: devUser._id.toString(),
      labels: ['security', 'auth'],
      dueDate: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10)
    });
    await request(app)
      .post(`/api/issues/${iHigh.body.issue.key}/transitions`)
      .set(authHeaders(adminToken))
      .send({ status: 'in_progress' });

    await request(app).post('/api/issues').set(authHeaders(adminToken)).send({
      projectId: privateKey,
      summary: 'Confidential key rotation',
      issueType: 'bug',
      priority: 'highest'
    });
  });

  test('pure JQL parser handles complex queries and rejects unsafe inputs', () => {
    const parsed = parseJql(
      'project = ALPH AND (status = "In Progress" OR priority IN (high, highest)) AND assignee = currentUser() AND text ~ "auth.*fix" ORDER BY priority DESC, created ASC'
    );
    expect(parsed.ast).toBeTruthy();
    expect(parsed.orderBy).toEqual([
      { field: 'priority', dir: 'DESC' },
      { field: 'createdAt', dir: 'ASC' }
    ]);

    expect(() => parseJql('project = ALPH AND $where = "1"')).toThrow(QuerySyntaxError);
    expect(() => parseJql('evilfield = 123')).toThrow(QuerySyntaxError);
    expect(() => parseJql('priority = ultra')).toThrow(QuerySyntaxError);
    expect(() => parseJql('project = "unterminated')).toThrow(QuerySyntaxError);
    expect(() => parseJql('priority > high')).toThrow(QuerySyntaxError);
    expect(() => parseJql('(((((((project = ALPH)))))))')).toThrow(QuerySyntaxError);
    expect(() => parseJql('project = ALPH '.repeat(90))).toThrow(QuerySyntaxError);
  });

  test('advanced search enforces project RBAC, resolves status names, and sorts priority semantically', async () => {
    const badParse = await request(app)
      .post('/api/filters/parse')
      .set(authHeaders(devToken))
      .send({ jql: 'status = todo AND $ne = 1' });
    expect(badParse.status).toBe(400);
    expect(badParse.body.valid).toBe(false);

    // Outsider cannot see ALPH or SECR even via explicit project query
    const outsiderSearch = await request(app)
      .post('/api/filters/search')
      .set(authHeaders(outsiderToken))
      .send({ jql: `project IN (${mainKey}, ${privateKey})` });
    expect(outsiderSearch.status).toBe(200);
    expect(outsiderSearch.body.total).toBe(0);

    // Developer sees only ALPH, never SECR
    const devAll = await request(app)
      .post('/api/filters/search')
      .set(authHeaders(devToken))
      .send({ jql: 'ORDER BY priority DESC' });
    expect(devAll.status).toBe(200);
    expect(devAll.body.total).toBe(2);
    expect(devAll.body.issues[0].priority).toBe('highest');
    expect(devAll.body.issues[1].priority).toBe('low');

    // Status display name + currentUser() + text ~ regex escaping
    const exactMatch = await request(app)
      .post('/api/filters/search')
      .set(authHeaders(devToken))
      .send({ jql: `project = ${mainKey} AND status = "In Progress" AND assignee = currentUser() AND text ~ "critical"` });
    expect(exactMatch.status).toBe(200);
    expect(exactMatch.body.total).toBe(1);
    expect(exactMatch.body.issues[0].summary).toBe('Highest critical auth fix');

    // Regex metacharacters are safely escaped (no match instead of regex injection)
    const regexTest = await request(app)
      .post('/api/filters/search')
      .set(authHeaders(devToken))
      .send({ jql: 'text ~ ".*"' });
    expect(regexTest.status).toBe(200);
    expect(regexTest.body.total).toBe(0);
  });

  test('saved filters enforce visibility, starring, and owner-only edits', async () => {
    const invalidSave = await request(app)
      .post('/api/filters')
      .set(authHeaders(adminToken))
      .send({ name: 'Bad', jql: 'unknownField = 1', visibility: 'private' });
    expect(invalidSave.status).toBe(400);

    const created = await request(app)
      .post('/api/filters')
      .set(authHeaders(adminToken))
      .send({
        name: 'Team Critical Bugs',
        description: 'Active highest-priority bugs',
        projectId: mainKey,
        jql: `project = ${mainKey} AND priority = highest`,
        columns: ['key', 'summary', 'status', 'priority'],
        visibility: 'project'
      });
    expect(created.status).toBe(201);
    const filterId = created.body.filter._id;

    // Project member can view & star it, cannot edit/delete it
    const devList = await request(app).get('/api/filters?scope=shared').set(authHeaders(devToken));
    expect(devList.status).toBe(200);
    expect(devList.body.filters.some(f => f._id === filterId)).toBe(true);

    const starRes = await request(app).post(`/api/filters/${filterId}/star`).set(authHeaders(devToken));
    expect(starRes.status).toBe(200);
    expect(starRes.body.starred).toBe(true);

    const devEdit = await request(app)
      .put(`/api/filters/${filterId}`)
      .set(authHeaders(devToken))
      .send({ name: 'Hijacked' });
    expect(devEdit.status).toBe(403);

    // Outsider cannot see project-scoped filter
    const outsiderGet = await request(app).get(`/api/filters/${filterId}`).set(authHeaders(outsiderToken));
    expect(outsiderGet.status).toBe(403);

    const delRes = await request(app).delete(`/api/filters/${filterId}`).set(authHeaders(adminToken));
    expect(delRes.status).toBe(200);
  });

  test('workflow builder validates RBAC, protects active statuses with remap, and enforces transitions', async () => {
    const denied = await request(app)
      .put(`/api/workflows/${mainKey}`)
      .set(authHeaders(devToken))
      .send({
        statuses: [
          { id: 'todo', name: 'TO DO', category: 'todo' },
          { id: 'done', name: 'DONE', category: 'done' }
        ],
        transitions: [{ from: 'todo', to: 'done', allowedRoles: ['admin'] }]
      });
    expect(denied.status).toBe(403);

    const orphanFail = await request(app)
      .put(`/api/workflows/${mainKey}`)
      .set(authHeaders(adminToken))
      .send({
        statuses: [
          { id: 'todo', name: 'TO DO', category: 'todo', color: '#64748b' },
          { id: 'qa_check', name: 'QA CHECK', category: 'in_progress', color: '#7c3aed' },
          { id: 'done', name: 'DONE', category: 'done', color: '#16a34a' }
        ],
        transitions: [
          { from: 'todo', to: 'qa_check', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
          { from: 'qa_check', to: 'done', allowedRoles: ['admin', 'manager'], requireComment: true }
        ]
      });
    expect(orphanFail.status).toBe(400);
    expect(orphanFail.body.message).toMatch(/in_progress/);

    const updated = await request(app)
      .put(`/api/workflows/${mainKey}`)
      .set(authHeaders(adminToken))
      .send({
        name: 'Strict Release Workflow',
        statuses: [
          { id: 'todo', name: 'TO DO', category: 'todo', color: '#64748b' },
          { id: 'qa_check', name: 'QA CHECK', category: 'in_progress', color: '#7c3aed' },
          { id: 'done', name: 'DONE', category: 'done', color: '#16a34a' }
        ],
        transitions: [
          { from: 'todo', to: 'qa_check', allowedRoles: ['admin', 'manager', 'developer'], requireComment: false },
          { from: 'qa_check', to: 'done', allowedRoles: ['admin', 'manager'], requireComment: true }
        ],
        statusRemap: { in_progress: 'qa_check' }
      });
    expect(updated.status).toBe(200);
    expect(updated.body.workflow.name).toBe('Strict Release Workflow');

    const remappedIssue = await WorkspaceIssue.findOne({ projectKey: mainKey, priority: 'highest' }).lean();
    expect(remappedIssue.status).toBe('qa_check');

    const devBlocked = await request(app)
      .post(`/api/issues/${remappedIssue.key}/transitions`)
      .set(authHeaders(devToken))
      .send({ status: 'done', comment: 'Trying to close' });
    expect(devBlocked.status).toBe(403);

    const noComment = await request(app)
      .post(`/api/issues/${remappedIssue.key}/transitions`)
      .set(authHeaders(adminToken))
      .send({ status: 'done' });
    expect(noComment.status).toBe(400);

    const withComment = await request(app)
      .post(`/api/issues/${remappedIssue.key}/transitions`)
      .set(authHeaders(adminToken))
      .send({ status: 'done', comment: 'Verified in staging' });
    expect(withComment.status).toBe(200);
    expect(withComment.body.issue.status).toBe('done');
  });
});
