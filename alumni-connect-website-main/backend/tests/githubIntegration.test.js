const crypto = require('crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const dbHandler = require('./setup');
const User = require('../models/User');
const GitHubConnection = require('../models/GitHubConnection');
const GitHubConnectedRepo = require('../models/GitHubConnectedRepo');
const GitHubObjectMapping = require('../models/GitHubObjectMapping');
const GitHubWebhookEvent = require('../models/GitHubWebhookEvent');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const { encrypt } = require('../utils/encryption');
const {
  verifyWebhookSignature,
  handleWebhookEvent
} = require('../services/githubIntegrationService');
const { app } = require('../server');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-github-integration-key-1234567890';
const tok = (u) => jwt.sign({ id: u._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });

describe('GitHub Integration & Webhook Engine', () => {
  let owner, outsider;
  let ownerTok, outsiderTok;
  let project;

  beforeAll(async () => {
    await dbHandler.connect();
    await GitHubConnection.syncIndexes();
    await GitHubConnectedRepo.syncIndexes();
    await GitHubObjectMapping.syncIndexes();
    await GitHubWebhookEvent.syncIndexes();
  });

  afterAll(async () => {
    await dbHandler.closeDatabase();
  });

  beforeEach(async () => {
    await dbHandler.clearDatabase();
    [owner, outsider] = await User.create([
      { name: 'GitHub Owner', email: 'gh-owner@example.com', password: 'Password123!', role: 'student', isActive: true, isVerified: true },
      { name: 'Outsider', email: 'gh-out@example.com', password: 'Password123!', role: 'alumni', isActive: true, isVerified: true }
    ]);
    ownerTok = tok(owner);
    outsiderTok = tok(outsider);

    const projRes = await request(app)
      .post('/api/projects/workspace')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ name: 'GitHub Sync Test', key: 'GHSY', template: 'scrum', visibility: 'private' });
    project = projRes.body.project;
  });

  test('enforces select:false on encryptedAccessToken and TTL on GitHubWebhookEvent', () => {
    expect(GitHubConnection.schema.path('encryptedAccessToken').options.select).toBe(false);
    const ttl = GitHubWebhookEvent.schema.indexes().find(([k]) => k.expiresAt === 1);
    expect(ttl).toBeDefined();
    expect(ttl[1].expireAfterSeconds).toBe(0);
  });

  test('never leaks encryptedAccessToken or secrets from /api/github/status', async () => {
    await GitHubConnection.create({
      user: owner._id,
      githubUserId: '12345',
      githubLogin: 'octo-owner',
      encryptedAccessToken: encrypt('gho_super_secret_token_value'),
      scopes: ['read:user', 'repo'],
      status: 'connected'
    });

    const res = await request(app)
      .get('/api/github/status')
      .set('Authorization', `Bearer ${ownerTok}`);

    expect(res.status).toBe(200);
    expect(res.body.connected).toBe(true);
    expect(res.body.connection.githubLogin).toBe('octo-owner');
    expect(res.body.connection.encryptedAccessToken).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('gho_super_secret_token_value');
  });

  test('fails closed on /oauth/start when env vars missing and builds PKCE URL when set', async () => {
    const prevId = process.env.GITHUB_CLIENT_ID;
    const prevSecret = process.env.GITHUB_CLIENT_SECRET;
    delete process.env.GITHUB_CLIENT_ID;
    delete process.env.GITHUB_CLIENT_SECRET;

    const missingRes = await request(app)
      .get('/api/github/oauth/start?projectKey=GHSY')
      .set('Authorization', `Bearer ${ownerTok}`);
    expect(missingRes.status).toBe(503);
    expect(missingRes.body.code).toBe('GITHUB_OAUTH_NOT_CONFIGURED');

    process.env.GITHUB_CLIENT_ID = 'test-client-id';
    process.env.GITHUB_CLIENT_SECRET = 'test-client-secret';

    const okRes = await request(app)
      .get('/api/github/oauth/start?projectKey=GHSY')
      .set('Authorization', `Bearer ${ownerTok}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.authorizationUrl).toContain('https://github.com/login/oauth/authorize');
    expect(okRes.body.authorizationUrl).toContain('code_challenge_method=S256');
    expect(okRes.body.authorizationUrl).toContain('state=');

    if (prevId !== undefined) process.env.GITHUB_CLIENT_ID = prevId;
    else delete process.env.GITHUB_CLIENT_ID;
    if (prevSecret !== undefined) process.env.GITHUB_CLIENT_SECRET = prevSecret;
    else delete process.env.GITHUB_CLIENT_SECRET;
  });

  test('enforces project RBAC on connected repo endpoints', async () => {
    const res = await request(app)
      .get('/api/github/projects/GHSY/repos')
      .set('Authorization', `Bearer ${outsiderTok}`);
    expect(res.status).toBe(403);
  });

  test('validates webhook HMAC-SHA256 signatures and rejects invalid requests', async () => {
    const prev = process.env.GITHUB_WEBHOOK_SECRET;
    process.env.GITHUB_WEBHOOK_SECRET = 'unit-test-webhook-secret';
    const raw = JSON.stringify({ zen: 'Design for failure.' });
    const validSig = `sha256=${crypto.createHmac('sha256', process.env.GITHUB_WEBHOOK_SECRET).update(raw).digest('hex')}`;

    expect(verifyWebhookSignature(raw, validSig)).toBe(true);
    expect(verifyWebhookSignature(raw, 'sha256=deadbeef')).toBe(false);
    expect(verifyWebhookSignature(`${raw} `, validSig)).toBe(false);

    const badReq = await request(app)
      .post('/api/github/webhook')
      .set('x-github-delivery', 'deliv-bad')
      .set('x-github-event', 'ping')
      .set('x-hub-signature-256', 'sha256=invalid')
      .send({ zen: 'nope' });
    expect(badReq.status).toBe(401);

    const goodReq = await request(app)
      .post('/api/github/webhook')
      .set('x-github-delivery', 'deliv-good-1')
      .set('x-github-event', 'ping')
      .set('x-hub-signature-256', validSig)
      .set('Content-Type', 'application/json')
      .send(raw);
    expect(goodReq.status).toBe(200);
    expect(goodReq.body.event).toBe('ping');

    if (prev !== undefined) process.env.GITHUB_WEBHOOK_SECRET = prev;
    else delete process.env.GITHUB_WEBHOOK_SECRET;
  });

  test('deduplicates webhook events and syncs issue close/reopen to linked WorkspaceIssue', async () => {
    const conn = await GitHubConnection.create({
      user: owner._id,
      githubUserId: '1',
      githubLogin: 'owner',
      encryptedAccessToken: encrypt('tok')
    });
    const repo = await GitHubConnectedRepo.create({
      project: project._id,
      connectedBy: owner._id,
      connection: conn._id,
      githubRepoId: '99999',
      owner: 'owner',
      name: 'demo',
      fullName: 'owner/demo'
    });
    const wsIssue = (await request(app)
      .post('/api/issues')
      .set('Authorization', `Bearer ${ownerTok}`)
      .set('x-mobile-app', 'capacitor')
      .send({ projectId: 'GHSY', summary: 'Linked bug', status: 'todo' })).body.issue;

    await GitHubObjectMapping.create({
      project: project._id,
      repo: repo._id,
      objectType: 'issue',
      githubId: '777',
      githubNumber: 12,
      title: 'Linked bug',
      state: 'open',
      workspaceIssue: wsIssue._id
    });

    const payload = {
      action: 'closed',
      repository: { id: 99999, full_name: 'owner/demo' },
      issue: { id: 777, number: 12, title: 'Linked bug', state: 'closed', html_url: 'https://github.com/owner/demo/issues/12', user: { login: 'owner' } }
    };

    const first = await handleWebhookEvent({ deliveryId: 'deliv-issue-1', eventName: 'issues', payload });
    expect(first.duplicate).toBe(false);
    expect(first.status).toBe('processed');

    const dup = await handleWebhookEvent({ deliveryId: 'deliv-issue-1', eventName: 'issues', payload });
    expect(dup.duplicate).toBe(true);

    const updatedIssue = await WorkspaceIssue.findById(wsIssue._id).lean();
    expect(updatedIssue.status).toBe('done');
    expect(updatedIssue.statusCategory).toBe('done');
  });

  test('reuses existing /login OAuth callback, enforces collab_ state, and rejects invalid or cross-user state', async () => {
    const prevId = process.env.GITHUB_CLIENT_ID;
    const prevSecret = process.env.GITHUB_CLIENT_SECRET;
    const prevCallback = process.env.GITHUB_OAUTH_CALLBACK_URL;
    const prevFrontend = process.env.FRONTEND_URL;
    const origFetch = global.fetch;

    process.env.GITHUB_CLIENT_ID = 'shared-login-client-id';
    process.env.GITHUB_CLIENT_SECRET = 'shared-login-client-secret';
    process.env.FRONTEND_URL = 'https://alumnex-connect.onrender.com';
    delete process.env.GITHUB_OAUTH_CALLBACK_URL;

    try {
      // 1. Start URL reuses /login callback, minimal scopes, and collab_ state prefix
      const startRes = await request(app)
        .get('/api/github/oauth/start?projectKey=GHSY')
        .set('Authorization', `Bearer ${ownerTok}`);
      expect(startRes.status).toBe(200);
      const authUrl = new URL(startRes.body.authorizationUrl);
      expect(authUrl.searchParams.get('redirect_uri')).toBe('https://alumnex-connect.onrender.com/login');
      expect(authUrl.searchParams.get('scope')).toBe('read:user user:email repo');
      const state = authUrl.searchParams.get('state');
      expect(state.startsWith('collab_')).toBe(true);

      // 2. Non-collab state is rejected (400)
      const badStateRes = await request(app)
        .post('/api/github/oauth/complete')
        .set('Authorization', `Bearer ${ownerTok}`)
        .set('x-mobile-app', 'capacitor')
        .send({ code: 'abc123', state: 'plain-login-state' });
      expect(badStateRes.status).toBe(400);
      expect(badStateRes.body.code).toBe('INVALID_OAUTH_STATE');

      // 3. Different user attempting to complete owner's state is rejected (403)
      const crossUserRes = await request(app)
        .post('/api/github/oauth/complete')
        .set('Authorization', `Bearer ${outsiderTok}`)
        .set('x-mobile-app', 'capacitor')
        .send({ code: 'abc123', state });
      expect(crossUserRes.status).toBe(403);
      expect(crossUserRes.body.code).toBe('GITHUB_OAUTH_STATE_USER_MISMATCH');

      // 4. Fresh state completes successfully for the matching signed-in user
      const startRes2 = await request(app)
        .get('/api/github/oauth/start?projectKey=GHSY')
        .set('Authorization', `Bearer ${ownerTok}`);
      const state2 = new URL(startRes2.body.authorizationUrl).searchParams.get('state');

      global.fetch = jest.fn(async (url) => {
        if (String(url).includes('/login/oauth/access_token')) {
          return {
            ok: true,
            json: async () => ({ access_token: 'gho_test_collab_token', token_type: 'bearer', scope: 'read:user,user:email,repo' })
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () => JSON.stringify({ id: 55501, login: 'octo-student', name: 'Octo Student', avatar_url: 'https://avatars.example/u', html_url: 'https://github.com/octo-student' })
        };
      });

      const okRes = await request(app)
        .post('/api/github/oauth/complete')
        .set('Authorization', `Bearer ${ownerTok}`)
        .set('x-mobile-app', 'capacitor')
        .send({ code: 'valid-code', state: state2 });

      expect(okRes.status).toBe(200);
      expect(okRes.body.connected).toBe(true);
      expect(okRes.body.connection.githubLogin).toBe('octo-student');
      expect(okRes.body.redirectPath).toBe('/project-collaboration/p/GHSY/github?github=connected');
      expect(JSON.stringify(okRes.body)).not.toContain('gho_test_collab_token');
    } finally {
      global.fetch = origFetch;
      if (prevId !== undefined) process.env.GITHUB_CLIENT_ID = prevId; else delete process.env.GITHUB_CLIENT_ID;
      if (prevSecret !== undefined) process.env.GITHUB_CLIENT_SECRET = prevSecret; else delete process.env.GITHUB_CLIENT_SECRET;
      if (prevCallback !== undefined) process.env.GITHUB_OAUTH_CALLBACK_URL = prevCallback; else delete process.env.GITHUB_OAUTH_CALLBACK_URL;
      if (prevFrontend !== undefined) process.env.FRONTEND_URL = prevFrontend; else delete process.env.FRONTEND_URL;
    }
  });

  test('lists paginated repos (including private/org) and immediately syncs all 6 data types on connect without webhooks', async () => {
    const origFetch = global.fetch;
    const prevWebhook = process.env.GITHUB_WEBHOOK_SECRET;
    delete process.env.GITHUB_WEBHOOK_SECRET;

    await GitHubConnection.create({
      user: owner._id,
      githubUserId: '55501',
      githubLogin: 'SrimanKumarV',
      encryptedAccessToken: encrypt('gho_test_sync_token'),
      scopes: ['read:user', 'user:email', 'repo'],
      status: 'connected'
    });

    const page1 = Array.from({ length: 100 }, (_, i) => ({
      id: 1000 + i,
      owner: { login: i % 2 === 0 ? 'SrimanKumarV' : 'my-org' },
      name: `repo-${i}`,
      full_name: `${i % 2 === 0 ? 'SrimanKumarV' : 'my-org'}/repo-${i}`,
      description: 'Sample repo',
      html_url: `https://github.com/SrimanKumarV/repo-${i}`,
      private: i === 0,
      default_branch: 'main',
      language: 'JavaScript',
      open_issues_count: 1,
      stargazers_count: 2,
      forks_count: 0,
      pushed_at: '2026-12-01T00:00:00Z'
    }));

    const targetRepo = {
      id: 9001,
      owner: { login: 'SrimanKumarV' },
      name: 'FSD',
      full_name: 'SrimanKumarV/FSD',
      description: 'Alumnex Connect monorepo',
      html_url: 'https://github.com/SrimanKumarV/FSD',
      private: false,
      default_branch: 'master',
      language: 'JavaScript',
      open_issues_count: 3,
      stargazers_count: 10,
      forks_count: 2,
      pushed_at: '2026-12-30T00:00:00Z'
    };

    const jsonRes = (body, status = 200, headers = {}) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (k) => headers[String(k).toLowerCase()] ?? null },
      text: async () => JSON.stringify(body)
    });

    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      const parsed = new URL(u);
      if (parsed.pathname === '/user/repos' && parsed.searchParams.get('page') === '1') return jsonRes(page1);
      if (parsed.pathname === '/user/repos' && parsed.searchParams.get('page') === '2') return jsonRes([targetRepo]);
      if (u.endsWith('/repos/SrimanKumarV/FSD')) return jsonRes(targetRepo);
      if (u.includes('/commits?')) {
        return jsonRes([{
          sha: 'abc1234567890',
          html_url: 'https://github.com/SrimanKumarV/FSD/commit/abc1234',
          commit: { message: 'feat: live sync test\nbody', author: { name: 'Sriman', date: '2026-12-30T01:00:00Z' } },
          author: { login: 'SrimanKumarV', avatar_url: 'https://avatars.example/s' }
        }]);
      }
      if (u.includes('/issues?')) {
        return jsonRes([
          { id: 101, number: 1, title: 'Sample Issue', state: 'open', html_url: 'https://github.com/SrimanKumarV/FSD/issues/1', user: { login: 'SrimanKumarV' }, labels: [{ name: 'bug' }], updated_at: '2026-12-30T02:00:00Z' },
          { id: 102, number: 2, title: 'Sample PR', state: 'open', html_url: 'https://github.com/SrimanKumarV/FSD/pull/2', user: { login: 'teammate' }, pull_request: { url: 'x' }, updated_at: '2026-12-30T02:05:00Z' }
        ]);
      }
      if (u.includes('/releases?')) {
        return jsonRes([{ id: 201, name: 'v1.0.0', tag_name: 'v1.0.0', html_url: 'https://github.com/SrimanKumarV/FSD/releases/tag/v1.0.0', author: { login: 'SrimanKumarV' }, published_at: '2026-12-29T00:00:00Z' }]);
      }
      if (u.includes('/actions/runs?')) {
        return jsonRes({ workflow_runs: [{ id: 301, run_number: 7, name: 'Build APK', conclusion: 'success', status: 'completed', head_branch: 'master', html_url: 'https://github.com/SrimanKumarV/FSD/actions/runs/301', actor: { login: 'SrimanKumarV' }, updated_at: '2026-12-30T03:00:00Z' }] });
      }
      if (u.includes('/contributors?')) {
        return jsonRes([
          { id: 11, login: 'SrimanKumarV', contributions: 420, avatar_url: 'https://avatars.example/s', html_url: 'https://github.com/SrimanKumarV', type: 'User' },
          { id: 12, login: 'teammate', contributions: 35, avatar_url: 'https://avatars.example/t', html_url: 'https://github.com/teammate', type: 'User' }
        ]);
      }
      return jsonRes({ message: 'Not found' }, 404);
    });

    try {
      // 1. Search scans page 2 and finds SrimanKumarV/FSD
      const searchRes = await request(app)
        .get('/api/github/repos?search=FSD')
        .set('Authorization', `Bearer ${ownerTok}`);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.repositories).toHaveLength(1);
      expect(searchRes.body.repositories[0].fullName).toBe('SrimanKumarV/FSD');

      // 2. Connect repo triggers immediate initial sync of all 6 types without GITHUB_WEBHOOK_SECRET
      const connRes = await request(app)
        .post('/api/github/projects/GHSY/repos')
        .set('Authorization', `Bearer ${ownerTok}`)
        .set('x-mobile-app', 'capacitor')
        .send({ owner: 'SrimanKumarV', name: 'FSD' });
      expect(connRes.status).toBe(201);
      expect(connRes.body.repository.syncStatus).toBe('synced');
      expect(connRes.body.initialSync).toEqual({
        commits: 1,
        issues: 1,
        pullRequests: 1,
        releases: 1,
        workflows: 1,
        contributors: 2
      });

      // 3. Verify all 6 activity tabs return synced data + search filters contributors
      for (const tabType of ['commit', 'issue', 'pull_request', 'release', 'workflow_run']) {
        const actRes = await request(app)
          .get(`/api/github/projects/GHSY/activity?objectType=${tabType}`)
          .set('Authorization', `Bearer ${ownerTok}`);
        expect(actRes.status).toBe(200);
        expect(actRes.body.items).toHaveLength(1);
      }
      const contribRes = await request(app)
        .get('/api/github/projects/GHSY/activity?objectType=commit&search=team')
        .set('Authorization', `Bearer ${ownerTok}`);
      expect(contribRes.status).toBe(200);
      expect(contribRes.body.contributors).toHaveLength(1);
      expect(contribRes.body.contributors[0].login).toBe('teammate');
      expect(contribRes.body.contributors[0].commits).toBe(35);

      // 4. Rate-limit error from GitHub surfaces clearly (429), not empty list
      global.fetch = jest.fn(async () => jsonRes({ message: 'API rate limit exceeded' }, 429, { 'x-ratelimit-remaining': '0' }));
      const rlRes = await request(app)
        .get('/api/github/repos')
        .set('Authorization', `Bearer ${ownerTok}`);
      expect(rlRes.status).toBe(429);
    } finally {
      global.fetch = origFetch;
      if (prevWebhook !== undefined) process.env.GITHUB_WEBHOOK_SECRET = prevWebhook;
    }
  });
});
