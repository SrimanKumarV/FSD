const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const User = require('../models/User');
const { app } = require('../server');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-workspace-phase5-key-1234567890';
const tok = (u) => jwt.sign({ id: u._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

describe('Project Collaboration Workspace — Phase 5 Timeline, Releases, Components, Pages', () => {
  let owner, dev, viewer;
  let ownerTok, devTok, viewerTok;

  beforeAll(async () => { await dbHandler.connect(); });
  afterAll(async () => { await dbHandler.closeDatabase(); });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    [owner, dev, viewer] = await User.create([
      { name: 'Alice Admin', email: 'alice5@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Bob Dev', email: 'bob5@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true },
      { name: 'Dan Viewer', email: 'dan5@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true }
    ]);
    ownerTok = tok(owner);
    devTok = tok(dev);
    viewerTok = tok(viewer);

    await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({
        name: 'Release Hub',
        key: 'REL',
        template: 'software_dev',
        visibility: 'private',
        members: [
          { userId: dev._id.toString(), role: 'developer' },
          { userId: viewer._id.toString(), role: 'viewer' }
        ]
      });
  });

  test('manages releases without auto-releasing past dates and protects linked issues on delete', async () => {
    const past = new Date(Date.now() - 86400000 * 5).toISOString();
    const rel = (await request(app).post('/api/releases').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({
      projectId: 'REL',
      name: 'v1.0.0',
      version: '1.0.0',
      releaseDate: past
    })).body.release;

    // Past date does NOT auto-mark RELEASED
    expect(rel.status).toBe('UNRELEASED');

    await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({
      projectId: 'REL',
      summary: 'Ship API',
      fixVersions: ['v1.0.0'],
      status: 'done'
    });

    const list = await request(app).get('/api/releases?projectId=REL').set('Authorization', `Bearer ${ownerTok}`);
    expect(list.status).toBe(200);
    expect(list.body.releases[0].status).toBe('UNRELEASED');
    expect(list.body.releases[0].metrics.progressPercent).toBe(100);

    // Delete blocked without force
    const blocked = await request(app).delete(`/api/releases/${rel._id}`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor');
    expect(blocked.status).toBe(400);

    // Explicit release status update
    const released = await request(app).put(`/api/releases/${rel._id}`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ status: 'RELEASED' });
    expect(released.body.release.status).toBe('RELEASED');
    expect(released.body.release.releasedAt).toBeTruthy();

    // Force delete succeeds
    const forced = await request(app).delete(`/api/releases/${rel._id}?force=true`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor');
    expect(forced.status).toBe(200);
  });

  test('manages components with dependency validation and issue stats', async () => {
    const devBlocked = await request(app).post('/api/components').set('Authorization', `Bearer ${devTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'REL', name: 'Auth' });
    expect(devBlocked.status).toBe(403);

    const comp = (await request(app).post('/api/components').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'REL', name: 'Backend API', lead: dev._id })).body.component;
    await request(app).post('/api/issues').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({ projectId: 'REL', summary: 'Auth endpoint', components: ['Backend API'] });

    const list = await request(app).get('/api/components?projectId=REL').set('Authorization', `Bearer ${ownerTok}`);
    expect(list.body.components[0].totalIssues).toBe(1);
    expect(list.body.components[0].openIssues).toBe(1);

    const delBlocked = await request(app).delete(`/api/components/${comp._id}`).set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor');
    expect(delBlocked.status).toBe(400);
  });

  test('loads timeline data and supports project pages CRUD with viewer RBAC', async () => {
    const ep = (await request(app).post('/api/epics').set('Authorization', `Bearer ${ownerTok}`).set('x-mobile-app', 'capacitor').send({
      projectId: 'REL',
      summary: 'Q1 Launch',
      startDate: new Date().toISOString(),
      dueDate: new Date(Date.now() + 86400000 * 30).toISOString()
    })).body.epic;
    expect(ep.key).toBe('REL-1');

    const tl = await request(app).get('/api/projects/REL/timeline').set('Authorization', `Bearer ${ownerTok}`);
    expect(tl.status).toBe(200);
    expect(tl.body.items.length).toBe(1);

    // Viewer cannot create page
    const viewerPage = await request(app).post('/api/projects/REL/pages').set('Authorization', `Bearer ${viewerTok}`).set('x-mobile-app', 'capacitor').send({ title: 'No' });
    expect(viewerPage.status).toBe(403);

    // Dev creates, updates, deletes page
    const pg = (await request(app).post('/api/projects/REL/pages').set('Authorization', `Bearer ${devTok}`).set('x-mobile-app', 'capacitor').send({ title: 'Architecture Spec', content: '# Overview', category: 'architecture' })).body.page;
    expect(pg.title).toBe('Architecture Spec');

    const upd = await request(app).put(`/api/projects/REL/pages/${pg._id}`).set('Authorization', `Bearer ${devTok}`).set('x-mobile-app', 'capacitor').send({ content: '# Updated Spec' });
    expect(upd.body.page.content).toBe('# Updated Spec');

    const del = await request(app).delete(`/api/projects/REL/pages/${pg._id}`).set('Authorization', `Bearer ${devTok}`).set('x-mobile-app', 'capacitor');
    expect(del.status).toBe(200);
  });
});
