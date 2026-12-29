const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const dbHandler = require('./setup');
const User = require('../models/User');
const Project = require('../models/Project');
const WorkspaceProject = require('../models/WorkspaceProject');
const WorkspaceMember = require('../models/WorkspaceMember');
const WorkspaceWorkflow = require('../models/WorkspaceWorkflow');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const WorkspaceSprint = require('../models/WorkspaceSprint');
const { app } = require('../server');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-phase1-key-1234567890';

function makeToken(user) {
  return jwt.sign({ id: user._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

describe('Project Collaboration Workspace — Phase 1 API & RBAC', () => {
  let owner, teammate, outsider, platformAdmin;
  let ownerToken, teammateToken, outsiderToken, adminToken;

  beforeAll(async () => {
    await dbHandler.connect();
  });

  afterAll(async () => {
    await dbHandler.closeDatabase();
  });

  beforeEach(async () => {
    await dbHandler.clearDatabase();

    [owner, teammate, outsider, platformAdmin] = await User.create([
      {
        name: 'Alice Owner',
        email: 'alice@example.com',
        password: 'Password123!',
        role: 'student',
        isActive: true,
        isVerified: true
      },
      {
        name: 'Bob Teammate',
        email: 'bob@example.com',
        password: 'Password123!',
        role: 'alumni',
        isActive: true,
        isVerified: true
      },
      {
        name: 'Eve Outsider',
        email: 'eve@example.com',
        password: 'Password123!',
        role: 'student',
        isActive: true,
        isVerified: true
      },
      {
        name: 'Admin User',
        email: 'admin@example.com',
        password: 'Password123!',
        role: 'admin',
        isActive: true,
        isVerified: true
      }
    ]);

    ownerToken = makeToken(owner);
    teammateToken = makeToken(teammate);
    outsiderToken = makeToken(outsider);
    adminToken = makeToken(platformAdmin);
  });

  test('rejects unauthenticated requests to workspace endpoints', async () => {
    const res = await request(app).get('/api/projects/workspace');
    expect(res.status).toBe(401);
  });

  test('returns all 5 project templates and role matrix', async () => {
    const res = await request(app)
      .get('/api/projects/workspace/templates')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const ids = res.body.templates.map(t => t.id);
    expect(ids).toEqual(expect.arrayContaining(['scrum', 'kanban', 'bug_tracking', 'software_dev', 'general']));
    expect(res.body.roles.length).toBe(5);
  });

  test('creates projects across templates, seeds workflow & owner admin membership, and rejects duplicate key', async () => {
    const createRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        name: 'Alumnex Core Platform',
        key: 'alum',
        description: 'Enterprise mentorship delivery',
        template: 'scrum',
        category: 'software',
        visibility: 'private',
        members: [{ userId: teammate._id.toString(), role: 'developer' }]
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.project.key).toBe('ALUM');
    expect(createRes.body.project.template).toBe('scrum');
    expect(createRes.body.project.myRole).toBe('admin');
    expect(createRes.body.project.memberCount).toBe(2);

    const wfCount = await WorkspaceWorkflow.countDocuments({ project: createRes.body.project._id });
    expect(wfCount).toBe(1);

    // Duplicate key rejected with 409
    const dupRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        name: 'Duplicate Key Project',
        key: 'ALUM',
        template: 'kanban'
      });
    expect(dupRes.status).toBe(409);

    // Invalid key rejected
    const badKey = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({ name: 'Bad Key', key: '1INVALID' });
    expect(badKey.status).toBe(400);

    // Bug tracking template creates defect statuses
    const bugRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({ name: 'QA Bug Tracker', key: 'BUGS', template: 'bug_tracking' });
    expect(bugRes.status).toBe(201);
    expect(bugRes.body.project.statuses.map(s => s.id)).toContain('reported');
    expect(bugRes.body.project.defaultIssueType).toBe('bug');
  });

  test('enforces strict cross-project RBAC and visibility boundaries', async () => {
    const createRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        name: 'Secret Roadmap',
        key: 'SEC',
        template: 'kanban',
        visibility: 'private'
      });

    const projectId = createRes.body.project._id;

    // Outsider cannot view private project by ID or key
    const blockedById = await request(app)
      .get(`/api/projects/workspace/${projectId}`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(blockedById.status).toBe(403);

    const blockedByKey = await request(app)
      .get('/api/projects/SEC/overview')
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(blockedByKey.status).toBe(403);

    // Outsider cannot add members
    const blockedAdd = await request(app)
      .post(`/api/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({ userId: outsider._id.toString(), role: 'admin' });
    expect(blockedAdd.status).toBe(403);

    // Platform admin can inspect
    const adminView = await request(app)
      .get(`/api/projects/workspace/${projectId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminView.status).toBe(200);
    expect(adminView.body.project.key).toBe('SEC');
  });

  test('computes real MongoDB aggregations for project overview with zero fake data', async () => {
    const createRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        name: 'Analytics Core',
        key: 'ANL',
        template: 'scrum',
        visibility: 'team',
        members: [{ userId: teammate._id.toString(), role: 'developer' }]
      });

    const projectId = createRes.body.project._id;

    const sprint = await WorkspaceSprint.create({
      project: projectId,
      name: 'Sprint 1',
      goal: 'Ship foundation',
      status: 'active',
      createdBy: owner._id
    });

    const pastDate = new Date(Date.now() - 86400000 * 3);
    const futureDate = new Date(Date.now() + 86400000 * 5);

    await WorkspaceIssue.create([
      {
        project: projectId,
        projectKey: 'ANL',
        issueNumber: 1,
        key: 'ANL-1',
        summary: 'Completed auth',
        status: 'done',
        statusCategory: 'done',
        reporter: owner._id,
        assignee: owner._id,
        sprint: sprint._id,
        storyPoints: 5
      },
      {
        project: projectId,
        projectKey: 'ANL',
        issueNumber: 2,
        key: 'ANL-2',
        summary: 'Overdue API task',
        status: 'in_progress',
        statusCategory: 'in_progress',
        reporter: owner._id,
        assignee: teammate._id,
        sprint: sprint._id,
        dueDate: pastDate,
        storyPoints: 3
      },
      {
        project: projectId,
        projectKey: 'ANL',
        issueNumber: 3,
        key: 'ANL-3',
        summary: 'Upcoming task',
        status: 'todo',
        statusCategory: 'todo',
        reporter: owner._id,
        dueDate: futureDate,
        storyPoints: 2
      }
    ]);

    const res = await request(app)
      .get('/api/projects/ANL/overview')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.overview.metrics).toEqual({
      totalIssues: 3,
      openIssues: 2,
      todoIssues: 1,
      inProgressIssues: 1,
      completedIssues: 1,
      overdueIssues: 1,
      completionPercent: 33
    });
    expect(res.body.overview.activeSprint.name).toBe('Sprint 1');
    expect(res.body.overview.activeSprint.totalPoints).toBe(8);
    expect(res.body.overview.activeSprint.completedPoints).toBe(5);
    expect(res.body.overview.upcomingDeadlines.length).toBe(2);
    expect(res.body.overview.workloadDistribution.length).toBe(3);
  });

  test('supports member lifecycle, role updates, last-admin protection, star & activity feed', async () => {
    const createRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({ name: 'Team Ops', key: 'OPS', template: 'general' });
    const projectId = createRes.body.project._id;

    // Add teammate by email
    const addRes = await request(app)
      .post(`/api/projects/${projectId}/members`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({ email: 'bob@example.com', role: 'manager' });
    expect(addRes.status).toBe(201);
    expect(addRes.body.member.role).toBe('manager');

    // Manager cannot demote admin
    const managerDemote = await request(app)
      .put(`/api/projects/${projectId}/members/${owner._id}`)
      .set('Authorization', `Bearer ${teammateToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({ role: 'viewer' });
    expect(managerDemote.status).toBe(403);

    // Owner cannot demote self when last admin
    const lastAdminDemote = await request(app)
      .put(`/api/projects/${projectId}/members/${owner._id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({ role: 'developer' });
    expect(lastAdminDemote.status).toBe(400);

    // Owner cannot be removed as last admin
    const lastAdminDelete = await request(app)
      .delete(`/api/projects/${projectId}/members/${owner._id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor');
    expect(lastAdminDelete.status).toBe(400);

    // Star & list starred
    const starRes = await request(app)
      .post(`/api/projects/${projectId}/star`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor');
    expect(starRes.status).toBe(200);
    expect(starRes.body.starred).toBe(true);

    const starredList = await request(app)
      .get('/api/projects/workspace?scope=starred')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(starredList.status).toBe(200);
    expect(starredList.body.projects.map(p => p.key)).toContain('OPS');

    // Activity stream reflects real project events
    const actRes = await request(app)
      .get(`/api/project-activity?projectId=${projectId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(actRes.status).toBe(200);
    expect(actRes.body.activity.length).toBeGreaterThanOrEqual(2);

    // Remove teammate
    const removeRes = await request(app)
      .delete(`/api/projects/${projectId}/members/${teammate._id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor');
    expect(removeRes.status).toBe(200);
  });

  test('preserves existing /api/projects showcase routes with zero collisions', async () => {
    const showcase = await Project.create({
      title: 'Showcase Portfolio App',
      description: 'Original student portfolio showcase',
      user: owner._id,
      tags: ['React', 'Node']
    });

    const listRes = await request(app).get('/api/projects');
    expect(listRes.status).toBe(200);
    expect(listRes.body.projects.length).toBe(1);
    expect(listRes.body.projects[0].title).toBe('Showcase Portfolio App');

    const singleRes = await request(app).get(`/api/projects/${showcase._id}`);
    expect(singleRes.status).toBe(200);
    expect(singleRes.body.title).toBe('Showcase Portfolio App');

    const likeRes = await request(app)
      .put(`/api/projects/${showcase._id}/like`)
      .set('Authorization', `Bearer ${teammateToken}`)
      .set('x-mobile-app', 'capacitor');
    expect(likeRes.status).toBe(200);
    expect(likeRes.body).toHaveLength(1);
  });

  test('archives and hard-deletes project cleanly (admin only)', async () => {
    const createRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        name: 'Disposable Project',
        key: 'DISP',
        template: 'kanban',
        members: [{ userId: teammate._id.toString(), role: 'developer' }]
      });
    const projectId = createRes.body.project._id;

    // Developer cannot archive/delete
    const devDelete = await request(app)
      .delete(`/api/projects/workspace/${projectId}`)
      .set('Authorization', `Bearer ${teammateToken}`)
      .set('x-mobile-app', 'capacitor');
    expect(devDelete.status).toBe(403);

    // Owner archives
    const archRes = await request(app)
      .delete(`/api/projects/workspace/${projectId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor');
    expect(archRes.status).toBe(200);
    expect(archRes.body.archived).toBe(true);

    // Owner hard deletes
    const hardRes = await request(app)
      .delete(`/api/projects/workspace/${projectId}?hard=true`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('x-mobile-app', 'capacitor');
    expect(hardRes.status).toBe(200);
    expect(await WorkspaceProject.countDocuments({ _id: projectId })).toBe(0);
    expect(await WorkspaceMember.countDocuments({ project: projectId })).toBe(0);
    expect(await WorkspaceWorkflow.countDocuments({ project: projectId })).toBe(0);
  });
});
