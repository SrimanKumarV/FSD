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
});
