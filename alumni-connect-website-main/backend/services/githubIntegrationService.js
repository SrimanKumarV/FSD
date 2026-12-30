const crypto = require('crypto');
const mongoose = require('mongoose');
const GitHubConnection = require('../models/GitHubConnection');
const GitHubConnectedRepo = require('../models/GitHubConnectedRepo');
const GitHubObjectMapping = require('../models/GitHubObjectMapping');
const GitHubWebhookEvent = require('../models/GitHubWebhookEvent');
const WorkspaceIssue = require('../models/WorkspaceIssue');
const { encrypt, decrypt } = require('../utils/encryption');
const { sha256Hex, timingSafeEqualStr, generateOpaqueToken } = require('../utils/cryptoTokens');
const cache = require('../utils/cache');
const coordinationRedis = require('../utils/coordinationRedis');
const { getProjectAccess, hasPermission } = require('./workspacePermissionService');
const { recordActivity } = require('./workspaceProjectService');
const { emitWorkspaceEvent } = require('../utils/workspaceRealtime');

const GITHUB_API_BASE = 'https://api.github.com';
const OAUTH_STATE_TTL_SECONDS = 600; // 10 minutes
const SYNC_LOCK_TTL_SECONDS = 90;
const REQUESTED_SCOPES = ['read:user', 'user:email', 'repo'];
const COLLAB_STATE_PREFIX = 'collab_';

function makeHttpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function getOAuthConfig() {
  const clientId = String(process.env.GITHUB_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GITHUB_CLIENT_SECRET || '').trim();
  const webhookSecret = String(process.env.GITHUB_WEBHOOK_SECRET || '').trim();
  const frontendUrl = String(process.env.FRONTEND_URL || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '');
  // Reuse the existing GitHub Login OAuth App callback (${FRONTEND_URL}/login) by default
  // so Project Collaboration connects without needing a second GitHub OAuth App.
  // Backend callback (/api/github/oauth/callback) remains supported if explicitly configured.
  const callbackUrl = String(
    process.env.GITHUB_OAUTH_CALLBACK_URL ||
    `${frontendUrl}/login`
  ).trim();

  return {
    configured: Boolean(clientId && clientSecret),
    webhookConfigured: Boolean(webhookSecret),
    clientId,
    clientSecret,
    webhookSecret,
    callbackUrl,
    frontendUrl,
    scopes: REQUESTED_SCOPES
  };
}

function sanitizeConnection(conn) {
  if (!conn) return null;
  const obj = typeof conn.toObject === 'function' ? conn.toObject() : conn;
  return {
    _id: obj._id,
    githubUserId: obj.githubUserId,
    githubLogin: obj.githubLogin,
    displayName: obj.displayName || obj.githubLogin,
    avatarUrl: obj.avatarUrl || '',
    profileUrl: obj.profileUrl || '',
    scopes: obj.scopes || [],
    status: obj.status,
    lastError: obj.lastError || null,
    connectedAt: obj.connectedAt,
    lastVerifiedAt: obj.lastVerifiedAt,
    disconnectedAt: obj.disconnectedAt || null
  };
}

/**
 * Low-level GitHub REST API wrapper with timeout, versioning headers, and rate-limit awareness.
 * Never logs Authorization headers or tokens.
 */
async function githubFetch(endpoint, { accessToken, method = 'GET', body = null, timeoutMs = 10000 } = {}) {
  const url = endpoint.startsWith('https://') ? endpoint : `${GITHUB_API_BASE}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Alumnex-Connect-Integration'
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (body !== null) headers['Content-Type'] = 'application/json';

    const res = await fetch(url, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });

    const rateLimitRemainingHeader = res.headers.get('x-ratelimit-remaining');
    const rateLimitResetHeader = res.headers.get('x-ratelimit-reset');
    const rateLimit = {
      remaining: rateLimitRemainingHeader !== null ? Number(rateLimitRemainingHeader) : null,
      resetAt: rateLimitResetHeader !== null ? new Date(Number(rateLimitResetHeader) * 1000) : null
    };

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (!res.ok) {
      if (res.status === 401) {
        throw makeHttpError(401, 'GitHub authorization expired or revoked. Please reconnect GitHub.', 'GITHUB_AUTH_REVOKED');
      }
      if (res.status === 403 && rateLimit.remaining === 0) {
        throw makeHttpError(429, 'GitHub API rate limit exceeded. Please try again after reset.', 'GITHUB_RATE_LIMITED');
      }
      if (res.status === 403) {
        throw makeHttpError(403, data?.message || 'GitHub denied access to this resource.', 'GITHUB_FORBIDDEN');
      }
      if (res.status === 404) {
        throw makeHttpError(404, data?.message || 'GitHub resource not found.', 'GITHUB_NOT_FOUND');
      }
      throw makeHttpError(res.status >= 400 && res.status < 600 ? res.status : 502, data?.message || 'GitHub API request failed.', 'GITHUB_API_ERROR');
    }

    return { data, rateLimit, status: res.status };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw makeHttpError(504, 'GitHub API timed out. Please retry shortly.', 'GITHUB_TIMEOUT');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function getConnectionStatus(userId) {
  const cfg = getOAuthConfig();
  const conn = await GitHubConnection.findOne({ user: userId }).lean();
  return {
    oauthConfigured: cfg.configured,
    webhookConfigured: cfg.webhookConfigured,
    requestedScopes: cfg.scopes,
    callbackUrl: cfg.callbackUrl,
    connected: Boolean(conn && conn.status === 'connected'),
    connection: sanitizeConnection(conn)
  };
}

/**
 * Generates an official GitHub OAuth authorization URL with CSRF state & PKCE (S256).
 */
async function buildOAuthStartUrl(userId, returnProjectKey = '') {
  const cfg = getOAuthConfig();
  if (!cfg.configured) {
    throw makeHttpError(
      503,
      'GitHub OAuth is not configured on this server. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.',
      'GITHUB_OAUTH_NOT_CONFIGURED'
    );
  }

  const state = `${COLLAB_STATE_PREFIX}${generateOpaqueToken(24)}`;
  const codeVerifier = generateOpaqueToken(32);
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

  const safeProjectKey = /^[A-Z0-9]{1,12}$/i.test(String(returnProjectKey || '').trim())
    ? String(returnProjectKey).trim().toUpperCase()
    : '';

  await cache.set(`gh:oauth:state:${sha256Hex(state)}`, {
    mode: 'project_collab',
    userId: String(userId),
    codeVerifier,
    returnProjectKey: safeProjectKey,
    createdAt: Date.now()
  }, OAUTH_STATE_TTL_SECONDS);

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.callbackUrl,
    scope: cfg.scopes.join(' '),
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256'
  });

  return {
    authorizationUrl: `https://github.com/login/oauth/authorize?${params.toString()}`,
    scopes: cfg.scopes
  };
}

async function exchangeAndSaveOAuthConnection({ userId, code, codeVerifier, cfg }) {
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code: String(code),
      redirect_uri: cfg.callbackUrl,
      code_verifier: codeVerifier
    })
  });
  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData?.access_token) {
    throw makeHttpError(400, tokenData?.error_description || tokenData?.error || 'GitHub token exchange failed.', tokenData?.error || 'token_exchange_failed');
  }

  const { data: ghUser } = await githubFetch('/user', { accessToken: tokenData.access_token });
  if (!ghUser?.id || !ghUser?.login) {
    throw makeHttpError(502, 'Unable to load GitHub profile.', 'profile_fetch_failed');
  }

  const encryptedAccessToken = encrypt(String(tokenData.access_token));
  const scopes = typeof tokenData.scope === 'string'
    ? tokenData.scope.split(/[,\s]+/).map(s => s.trim()).filter(Boolean)
    : cfg.scopes;

  return GitHubConnection.findOneAndUpdate(
    { user: userId },
    {
      $set: {
        githubUserId: String(ghUser.id),
        githubLogin: String(ghUser.login),
        displayName: String(ghUser.name || ghUser.login),
        avatarUrl: String(ghUser.avatar_url || ''),
        profileUrl: String(ghUser.html_url || ''),
        encryptedAccessToken,
        tokenType: String(tokenData.token_type || 'bearer'),
        scopes,
        status: 'connected',
        lastError: null,
        connectedAt: new Date(),
        lastVerifiedAt: new Date(),
        disconnectedAt: null
      }
    },
    { upsert: true, returnDocument: 'after' }
  );
}

/**
 * Completes Project Collaboration GitHub OAuth from the shared frontend callback (/login?code=...&state=collab_...).
 * Enforces CSRF state validity, PKCE verifier, and strict logged-in user match.
 */
async function completeOAuthFromClient({ userId, code, state, error, errorDescription }) {
  const cfg = getOAuthConfig();
  if (error) {
    throw makeHttpError(400, String(errorDescription || error || 'access_denied').slice(0, 120), 'GITHUB_OAUTH_DENIED');
  }
  if (!code || !state || !String(state).startsWith(COLLAB_STATE_PREFIX)) {
    throw makeHttpError(400, 'Missing or invalid GitHub authorization state.', 'INVALID_OAUTH_STATE');
  }
  if (!cfg.configured) {
    throw makeHttpError(503, 'GitHub OAuth is not configured on this server.', 'GITHUB_OAUTH_NOT_CONFIGURED');
  }

  const stateKey = `gh:oauth:state:${sha256Hex(String(state))}`;
  const stored = await cache.get(stateKey);
  await cache.del(stateKey);

  if (!stored || !stored.userId || !stored.codeVerifier) {
    throw makeHttpError(400, 'GitHub authorization state is invalid or expired. Please try again.', 'INVALID_OAUTH_STATE');
  }
  if (stored.mode && stored.mode !== 'project_collab') {
    throw makeHttpError(400, 'OAuth state mode mismatch.', 'INVALID_OAUTH_STATE');
  }
  if (String(stored.userId) !== String(userId)) {
    throw makeHttpError(403, 'GitHub authorization state does not match the signed-in account.', 'GITHUB_OAUTH_STATE_USER_MISMATCH');
  }

  const conn = await exchangeAndSaveOAuthConnection({
    userId: stored.userId,
    code,
    codeVerifier: stored.codeVerifier,
    cfg
  });

  const redirectPath = stored.returnProjectKey
    ? `/project-collaboration/p/${stored.returnProjectKey}/github?github=connected`
    : '/project-collaboration?github=connected';

  return {
    connected: true,
    connection: sanitizeConnection(conn),
    redirectPath
  };
}

/**
 * Handles direct backend GitHub OAuth callback (/api/github/oauth/callback) when explicitly configured.
 */
async function handleOAuthCallback({ code, state, error, errorDescription }) {
  const cfg = getOAuthConfig();
  const baseReturn = `${cfg.frontendUrl}/project-collaboration`;

  if (error) {
    const reason = encodeURIComponent(String(errorDescription || error || 'access_denied').slice(0, 120));
    return `${baseReturn}?github=error&reason=${reason}`;
  }
  if (!code || !state) {
    return `${baseReturn}?github=error&reason=missing_code_or_state`;
  }
  if (!cfg.configured) {
    return `${baseReturn}?github=error&reason=oauth_not_configured`;
  }

  const stateKey = `gh:oauth:state:${sha256Hex(String(state))}`;
  const stored = await cache.get(stateKey);
  await cache.del(stateKey);

  if (!stored || !stored.userId || !stored.codeVerifier) {
    return `${baseReturn}?github=error&reason=invalid_or_expired_state`;
  }

  const targetPath = stored.returnProjectKey
    ? `${cfg.frontendUrl}/project-collaboration/p/${stored.returnProjectKey}/github`
    : baseReturn;

  try {
    await exchangeAndSaveOAuthConnection({
      userId: stored.userId,
      code,
      codeVerifier: stored.codeVerifier,
      cfg
    });

    return `${targetPath}?github=connected`;
  } catch (err) {
    return `${targetPath}?github=error&reason=${encodeURIComponent(err.code || 'callback_failed')}`;
  }
}

async function disconnectGitHub(userId) {
  const conn = await GitHubConnection.findOne({ user: userId });
  if (!conn) {
    return { disconnected: true };
  }
  conn.status = 'disconnected';
  conn.encryptedAccessToken = encrypt('revoked');
  conn.lastError = null;
  conn.disconnectedAt = new Date();
  await conn.save();
  return { disconnected: true };
}

async function getDecryptedTokenForConnection(connectionIdOrUser, { byUser = false } = {}) {
  const query = byUser
    ? { user: connectionIdOrUser }
    : { _id: connectionIdOrUser };
  const conn = await GitHubConnection.findOne(query).select('+encryptedAccessToken');
  if (!conn || conn.status !== 'connected') {
    throw makeHttpError(401, 'GitHub account is not connected. Please connect GitHub first.', 'GITHUB_NOT_CONNECTED');
  }
  const token = decrypt(conn.encryptedAccessToken);
  if (!token || token === 'revoked') {
    conn.status = 'revoked';
    conn.lastError = 'Stored GitHub token is invalid or revoked.';
    await conn.save();
    throw makeHttpError(401, 'GitHub authorization is no longer valid. Please reconnect GitHub.', 'GITHUB_AUTH_REVOKED');
  }
  return { conn, accessToken: token };
}

/**
 * Lists accessible GitHub repositories for the authenticated user without auto-importing private repos.
 */
async function listAccessibleRepos(userId, { search = '', owner = '', visibility = 'all', page = 1, perPage = 100 } = {}) {
  const { conn, accessToken } = await getDecryptedTokenForConnection(userId, { byUser: true });
  const safePage = Math.max(1, Math.min(20, Number(page) || 1));
  const safePerPage = Math.max(1, Math.min(100, Number(perPage) || 100));
  const s = String(search || '').trim().toLowerCase();
  const o = String(owner || '').trim().toLowerCase();

  try {
    // When searching, scan up to 3 pages (300 repos) so older repos like SrimanKumarV/FSD are always discovered.
    const maxPagesToScan = s ? 3 : 1;
    let combined = [];
    let lastRateLimit = { remaining: null, resetAt: null };
    let hasMore = false;
    let currentPage = safePage;

    for (let i = 0; i < maxPagesToScan; i++) {
      const query = new URLSearchParams({
        sort: 'updated',
        direction: 'desc',
        per_page: String(safePerPage),
        page: String(currentPage),
        affiliation: 'owner,collaborator,organization_member'
      });
      const { data, rateLimit } = await githubFetch(`/user/repos?${query.toString()}`, { accessToken });
      lastRateLimit = rateLimit;
      const batch = Array.isArray(data) ? data : [];
      combined = combined.concat(batch);
      hasMore = batch.length === safePerPage;
      if (!hasMore) break;
      currentPage += 1;
    }

    const seen = new Set();
    const repositories = combined
      .filter((r) => {
        const idStr = String(r.id);
        if (seen.has(idStr)) return false;
        seen.add(idStr);
        if (visibility === 'public' && r.private) return false;
        if (visibility === 'private' && !r.private) return false;
        if (o && String(r.owner?.login || '').toLowerCase() !== o) return false;
        if (s && !`${r.full_name} ${r.description || ''}`.toLowerCase().includes(s)) return false;
        return true;
      })
      .map((r) => ({
        githubRepoId: String(r.id),
        owner: r.owner?.login || '',
        name: r.name,
        fullName: r.full_name,
        description: r.description || '',
        htmlUrl: r.html_url || '',
        isPrivate: Boolean(r.private),
        defaultBranch: r.default_branch || 'main',
        language: r.language || '',
        openIssuesCount: Number(r.open_issues_count) || 0,
        stargazersCount: Number(r.stargazers_count) || 0,
        forksCount: Number(r.forks_count) || 0,
        pushedAt: r.pushed_at || r.updated_at || null
      }));

    return {
      repositories,
      page: safePage,
      perPage: safePerPage,
      hasMore,
      rateLimit: lastRateLimit,
      connection: sanitizeConnection(conn)
    };
  } catch (err) {
    if (err.code === 'GITHUB_AUTH_REVOKED') {
      conn.status = 'revoked';
      conn.lastError = err.message;
      await conn.save();
    }
    throw err;
  }
}

async function listProjectConnectedRepos(projectIdentifier, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  const repos = await GitHubConnectedRepo.find({ project: access.project._id })
    .populate('connectedBy', 'name photo')
    .sort({ updatedAt: -1 })
    .lean();
  return { repositories: repos, project: { _id: access.project._id, key: access.project.key, name: access.project.name } };
}

async function connectRepositoryToProject(projectIdentifier, repoPayload, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_members')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can connect repositories.');
  }

  const { conn, accessToken } = await getDecryptedTokenForConnection(user._id || user.id, { byUser: true });
  const owner = String(repoPayload?.owner || '').trim();
  const name = String(repoPayload?.name || '').trim();
  if (!owner || !name || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(name)) {
    throw makeHttpError(400, 'Valid repository owner and name are required.');
  }

  const { data: ghRepo, rateLimit } = await githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, { accessToken });

  const doc = await GitHubConnectedRepo.findOneAndUpdate(
    { project: access.project._id, githubRepoId: String(ghRepo.id) },
    {
      $set: {
        connectedBy: user._id || user.id,
        connection: conn._id,
        owner: ghRepo.owner?.login || owner,
        name: ghRepo.name || name,
        fullName: ghRepo.full_name || `${owner}/${name}`,
        description: String(ghRepo.description || '').slice(0, 1000),
        htmlUrl: ghRepo.html_url || '',
        isPrivate: Boolean(ghRepo.private),
        defaultBranch: ghRepo.default_branch || 'main',
        language: ghRepo.language || '',
        openIssuesCount: Number(ghRepo.open_issues_count) || 0,
        stargazersCount: Number(ghRepo.stargazers_count) || 0,
        forksCount: Number(ghRepo.forks_count) || 0,
        rateLimitRemaining: rateLimit.remaining,
        rateLimitResetAt: rateLimit.resetAt,
        syncStatus: 'idle',
        lastSyncError: null
      }
    },
    { upsert: true, returnDocument: 'after' }
  );

  await recordActivity({
    projectId: access.project._id,
    actorId: user._id || user.id,
    action: 'github.repo_connected',
    entityType: 'project',
    entityId: access.project._id,
    summary: `connected GitHub repository ${doc.fullName}`
  });

  emitWorkspaceEvent(access.project._id, 'github:repoConnected', { repoId: String(doc._id), fullName: doc.fullName });

  // Immediately run an initial sync (best-effort; webhooks are optional) so all 6 tabs populate on connect.
  let initialSync = null;
  let finalRepo = doc;
  try {
    const syncRes = await syncRepository(String(access.project._id), String(doc._id), user);
    initialSync = syncRes.synced;
    finalRepo = syncRes.repository;
  } catch (syncErr) {
    initialSync = { error: String(syncErr.message || 'Initial sync failed').slice(0, 300) };
  }

  return { repository: finalRepo, initialSync };
}

async function disconnectRepositoryFromProject(projectIdentifier, repoId, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!hasPermission(access, 'manage_members')) {
    throw makeHttpError(403, 'Only Project Administrators or Managers can disconnect repositories.');
  }
  if (!mongoose.Types.ObjectId.isValid(String(repoId))) {
    throw makeHttpError(400, 'Invalid repository ID.');
  }

  const repo = await GitHubConnectedRepo.findOneAndDelete({ _id: repoId, project: access.project._id });
  if (!repo) throw makeHttpError(404, 'Connected repository not found.');

  await recordActivity({
    projectId: access.project._id,
    actorId: user._id || user.id,
    action: 'github.repo_disconnected',
    entityType: 'project',
    entityId: access.project._id,
    summary: `disconnected GitHub repository ${repo.fullName}`
  });

  return { disconnected: true, fullName: repo.fullName };
}

/**
 * Incremental repository synchronization protected by a distributed Redis lock
 * so multiple Render backends never sync the same repository concurrently.
 */
async function syncRepository(projectIdentifier, repoId, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!mongoose.Types.ObjectId.isValid(String(repoId))) {
    throw makeHttpError(400, 'Invalid repository ID.');
  }

  const repo = await GitHubConnectedRepo.findOne({ _id: repoId, project: access.project._id });
  if (!repo) throw makeHttpError(404, 'Connected repository not found.');

  const lockKey = `lock:github:sync:${repo._id}`;
  const lock = await coordinationRedis.acquireLock(lockKey, SYNC_LOCK_TTL_SECONDS);
  if (!lock.acquired) {
    throw makeHttpError(409, 'A synchronization is already running for this repository. Please wait a moment.', 'SYNC_IN_PROGRESS');
  }

  const counts = { commits: 0, issues: 0, pullRequests: 0, releases: 0, workflows: 0, contributors: 0 };
  const warnings = [];
  try {
    repo.syncStatus = 'syncing';
    repo.lastSyncError = null;
    await repo.save();

    const { accessToken } = await getDecryptedTokenForConnection(repo.connection);
    const base = `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;

    const { data: ghRepo, rateLimit } = await githubFetch(base, { accessToken });
    repo.description = String(ghRepo.description || '').slice(0, 1000);
    repo.defaultBranch = ghRepo.default_branch || repo.defaultBranch;
    repo.language = ghRepo.language || '';
    repo.openIssuesCount = Number(ghRepo.open_issues_count) || 0;
    repo.stargazersCount = Number(ghRepo.stargazers_count) || 0;
    repo.forksCount = Number(ghRepo.forks_count) || 0;
    repo.rateLimitRemaining = rateLimit.remaining;
    repo.rateLimitResetAt = rateLimit.resetAt;

    // 1. Commits (bounded incremental fetch)
    if (repo.syncConfig?.commits !== false) {
      const { data: commits } = await githubFetch(`${base}/commits?per_page=30`, { accessToken });
      for (const c of Array.isArray(commits) ? commits : []) {
        await GitHubObjectMapping.findOneAndUpdate(
          { repo: repo._id, objectType: 'commit', githubId: String(c.sha) },
          {
            $set: {
              project: repo.project,
              commitSha: String(c.sha),
              htmlUrl: c.html_url || '',
              title: String(c.commit?.message || '').split('\n')[0].slice(0, 500),
              state: 'committed',
              authorLogin: c.author?.login || c.commit?.author?.name || 'unknown',
              authorAvatar: c.author?.avatar_url || '',
              branch: repo.defaultBranch,
              eventTimestamp: c.commit?.author?.date ? new Date(c.commit.author.date) : new Date(),
              lastOrigin: 'github',
              lastSyncedAt: new Date()
            }
          },
          { upsert: true }
        );
        counts.commits += 1;
      }
    }

    // 2. Issues & Pull Requests
    if (repo.syncConfig?.issues !== false || repo.syncConfig?.pullRequests !== false) {
      const { data: rawItems } = await githubFetch(`${base}/issues?state=all&sort=updated&per_page=30`, { accessToken });
      for (const item of Array.isArray(rawItems) ? rawItems : []) {
        const isPR = Boolean(item.pull_request);
        if (isPR && repo.syncConfig?.pullRequests === false) continue;
        if (!isPR && repo.syncConfig?.issues === false) continue;

        const objectType = isPR ? 'pull_request' : 'issue';
        await GitHubObjectMapping.findOneAndUpdate(
          { repo: repo._id, objectType, githubId: String(item.id) },
          {
            $set: {
              project: repo.project,
              githubNumber: Number(item.number),
              htmlUrl: item.html_url || '',
              title: String(item.title || '').slice(0, 500),
              state: String(item.state || 'open'),
              authorLogin: item.user?.login || 'unknown',
              authorAvatar: item.user?.avatar_url || '',
              labels: (item.labels || []).map(l => (typeof l === 'string' ? l : l.name)).filter(Boolean).slice(0, 15),
              eventTimestamp: item.updated_at ? new Date(item.updated_at) : new Date(),
              metadata: { comments: Number(item.comments) || 0, draft: Boolean(item.draft) },
              lastOrigin: 'github',
              lastSyncedAt: new Date()
            }
          },
          { upsert: true }
        );
        if (isPR) counts.pullRequests += 1;
        else counts.issues += 1;
      }
    }

    // 3. Releases (best-effort, surface warnings instead of silently swallowing)
    if (repo.syncConfig?.releases !== false) {
      try {
        const { data: releases } = await githubFetch(`${base}/releases?per_page=15`, { accessToken });
        for (const rel of Array.isArray(releases) ? releases : []) {
          await GitHubObjectMapping.findOneAndUpdate(
            { repo: repo._id, objectType: 'release', githubId: String(rel.id) },
            {
              $set: {
                project: repo.project,
                htmlUrl: rel.html_url || '',
                title: String(rel.name || rel.tag_name || '').slice(0, 500),
                state: rel.prerelease ? 'prerelease' : (rel.draft ? 'draft' : 'published'),
                authorLogin: rel.author?.login || 'unknown',
                authorAvatar: rel.author?.avatar_url || '',
                branch: rel.tag_name || '',
                eventTimestamp: rel.published_at ? new Date(rel.published_at) : new Date(),
                lastOrigin: 'github',
                lastSyncedAt: new Date()
              }
            },
            { upsert: true }
          );
          counts.releases += 1;
        }
      } catch (relErr) {
        warnings.push(`Releases: ${relErr.message || 'unavailable'}`);
      }
    }

    // 4. GitHub Actions workflow runs (best-effort; never touches secrets)
    if (repo.syncConfig?.workflows !== false) {
      try {
        const { data: wfData } = await githubFetch(`${base}/actions/runs?per_page=15`, { accessToken });
        for (const run of Array.isArray(wfData?.workflow_runs) ? wfData.workflow_runs : []) {
          await GitHubObjectMapping.findOneAndUpdate(
            { repo: repo._id, objectType: 'workflow_run', githubId: String(run.id) },
            {
              $set: {
                project: repo.project,
                githubNumber: Number(run.run_number) || null,
                htmlUrl: run.html_url || '',
                title: String(run.name || run.display_title || 'Workflow').slice(0, 500),
                state: String(run.conclusion || run.status || 'unknown'),
                authorLogin: run.actor?.login || 'unknown',
                authorAvatar: run.actor?.avatar_url || '',
                branch: run.head_branch || '',
                eventTimestamp: run.updated_at ? new Date(run.updated_at) : new Date(),
                metadata: { status: run.status, conclusion: run.conclusion, event: run.event },
                lastOrigin: 'github',
                lastSyncedAt: new Date()
              }
            },
            { upsert: true }
          );
          counts.workflows += 1;
        }
      } catch (wfErr) {
        warnings.push(`Actions: ${wfErr.message || 'unavailable'}`);
      }
    }

    // 5. Repository Contributors (best-effort; populates full contributor counts beyond latest 30 commits)
    try {
      const { data: contribs } = await githubFetch(`${base}/contributors?per_page=30`, { accessToken });
      for (const c of Array.isArray(contribs) ? contribs : []) {
        if (!c?.login) continue;
        await GitHubObjectMapping.findOneAndUpdate(
          { repo: repo._id, objectType: 'contributor', githubId: String(c.id || c.login) },
          {
            $set: {
              project: repo.project,
              htmlUrl: c.html_url || '',
              title: String(c.login).slice(0, 500),
              state: 'contributor',
              authorLogin: String(c.login),
              authorAvatar: c.avatar_url || '',
              metadata: { contributions: Number(c.contributions) || 0, type: c.type || 'User' },
              eventTimestamp: new Date(),
              lastOrigin: 'github',
              lastSyncedAt: new Date()
            }
          },
          { upsert: true }
        );
        counts.contributors += 1;
      }
    } catch (contribErr) {
      warnings.push(`Contributors: ${contribErr.message || 'unavailable'}`);
    }

    repo.syncStatus = 'synced';
    repo.lastSyncedAt = new Date();
    repo.lastSyncError = warnings.length > 0 ? warnings.join(' · ').slice(0, 500) : null;
    await repo.save();

    emitWorkspaceEvent(repo.project, 'github:synced', { repoId: String(repo._id), fullName: repo.fullName, counts });
    return { repository: repo, synced: counts, warnings };
  } catch (err) {
    repo.syncStatus = 'error';
    repo.lastSyncError = String(err.message || 'Sync failed').slice(0, 500);
    await repo.save();
    throw err;
  } finally {
    await coordinationRedis.releaseLock(lockKey, lock.lockValue).catch(() => {});
  }
}

async function getProjectGitHubActivity(projectIdentifier, { objectType = '', repoId = '', search = '', limit = 50 } = {}, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);

  const filter = { project: access.project._id };
  if (['commit', 'issue', 'pull_request', 'release', 'workflow_run', 'contributor'].includes(objectType)) {
    filter.objectType = objectType;
  }
  if (repoId && mongoose.Types.ObjectId.isValid(String(repoId))) {
    filter.repo = repoId;
  }

  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const q = String(search || '').trim().toLowerCase();
  let items = await GitHubObjectMapping.find(filter)
    .populate('repo', 'fullName htmlUrl isPrivate')
    .populate('workspaceIssue', 'key status statusCategory')
    .sort({ eventTimestamp: -1 })
    .limit(safeLimit)
    .lean();

  if (q) {
    items = items.filter(i => `${i.title} ${i.authorLogin} ${i.commitSha || ''} ${i.branch || ''}`.toLowerCase().includes(q));
  }

  const contribMatch = { project: access.project._id, objectType: 'contributor' };
  if (repoId && mongoose.Types.ObjectId.isValid(String(repoId))) {
    contribMatch.repo = new mongoose.Types.ObjectId(String(repoId));
  }
  let syncedContribs = await GitHubObjectMapping.aggregate([
    { $match: contribMatch },
    {
      $group: {
        _id: '$authorLogin',
        commits: { $sum: { $ifNull: ['$metadata.contributions', 0] } },
        avatarUrl: { $first: '$authorAvatar' },
        htmlUrl: { $first: '$htmlUrl' },
        lastCommitAt: { $max: '$eventTimestamp' }
      }
    },
    { $sort: { commits: -1 } },
    { $limit: 50 }
  ]);

  if (syncedContribs.length === 0) {
    const commitMatch = { project: access.project._id, objectType: 'commit' };
    if (repoId && mongoose.Types.ObjectId.isValid(String(repoId))) {
      commitMatch.repo = new mongoose.Types.ObjectId(String(repoId));
    }
    syncedContribs = await GitHubObjectMapping.aggregate([
      { $match: commitMatch },
      {
        $group: {
          _id: '$authorLogin',
          commits: { $sum: 1 },
          avatarUrl: { $first: '$authorAvatar' },
          lastCommitAt: { $max: '$eventTimestamp' }
        }
      },
      { $sort: { commits: -1 } },
      { $limit: 50 }
    ]);
  }

  const contributors = syncedContribs
    .filter(c => !q || String(c._id || '').toLowerCase().includes(q))
    .map(c => ({
      login: c._id,
      commits: c.commits,
      avatarUrl: c.avatarUrl || '',
      htmlUrl: c.htmlUrl || '',
      lastCommitAt: c.lastCommitAt
    }));

  return { items, contributors };
}

/**
 * Bidirectional sync: creates a linked GitHub issue from an Alumnex WorkspaceIssue.
 */
async function createGitHubIssueFromWorkspace(projectIdentifier, issueId, repoId, user) {
  const access = await getProjectAccess(projectIdentifier, user);
  if (!access.allowed) throw makeHttpError(access.status, access.message);
  if (!mongoose.Types.ObjectId.isValid(String(issueId)) || !mongoose.Types.ObjectId.isValid(String(repoId))) {
    throw makeHttpError(400, 'Valid issueId and repoId are required.');
  }

  const [issue, repo] = await Promise.all([
    WorkspaceIssue.findOne({ _id: issueId, project: access.project._id }),
    GitHubConnectedRepo.findOne({ _id: repoId, project: access.project._id })
  ]);
  if (!issue) throw makeHttpError(404, 'Workspace issue not found.');
  if (!repo) throw makeHttpError(404, 'Connected repository not found.');

  const existingMap = await GitHubObjectMapping.findOne({ repo: repo._id, objectType: 'issue', workspaceIssue: issue._id }).lean();
  if (existingMap) {
    return { mapping: existingMap, alreadyLinked: true };
  }

  const { accessToken } = await getDecryptedTokenForConnection(repo.connection);
  const { data: ghIssue } = await githubFetch(`/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/issues`, {
    accessToken,
    method: 'POST',
    body: {
      title: `[${issue.key}] ${issue.summary}`,
      body: `${issue.description || ''}\n\n---\n_Synced from Alumnex Connect (${issue.key})_`.trim(),
      labels: Array.isArray(issue.labels) ? issue.labels.slice(0, 10) : []
    }
  });

  const mapping = await GitHubObjectMapping.findOneAndUpdate(
    { repo: repo._id, objectType: 'issue', githubId: String(ghIssue.id) },
    {
      $set: {
        project: access.project._id,
        githubNumber: Number(ghIssue.number),
        htmlUrl: ghIssue.html_url || '',
        title: ghIssue.title,
        state: ghIssue.state,
        authorLogin: ghIssue.user?.login || 'alumnex',
        authorAvatar: ghIssue.user?.avatar_url || '',
        labels: (ghIssue.labels || []).map(l => (typeof l === 'string' ? l : l.name)).filter(Boolean),
        workspaceIssue: issue._id,
        lastOrigin: 'alumnex',
        lastSyncedAt: new Date(),
        eventTimestamp: new Date()
      }
    },
    { upsert: true, returnDocument: 'after' }
  );

  await recordActivity({
    projectId: access.project._id,
    actorId: user._id || user.id,
    action: 'github.issue_linked',
    entityType: 'issue',
    entityId: issue._id,
    summary: `linked ${issue.key} to GitHub issue ${repo.fullName}#${ghIssue.number}`
  });

  return { mapping, alreadyLinked: false };
}

/**
 * Verifies GitHub webhook HMAC-SHA256 signature using constant-time comparison over raw request bytes.
 */
function verifyWebhookSignature(rawBody, signatureHeader, secret = getOAuthConfig().webhookSecret) {
  if (!secret || !signatureHeader || !rawBody) return false;
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody));
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(bodyStr).digest('hex')}`;
  return timingSafeEqualStr(expected, String(signatureHeader));
}

/**
 * Idempotent GitHub webhook event handler with deduplication and loop prevention.
 */
async function handleWebhookEvent({ deliveryId, eventName, payload }) {
  if (!deliveryId || !eventName) {
    throw makeHttpError(400, 'Missing X-GitHub-Delivery or X-GitHub-Event header.');
  }

  try {
    await GitHubWebhookEvent.create({
      deliveryId: String(deliveryId),
      eventName: String(eventName),
      action: String(payload?.action || ''),
      repoFullName: String(payload?.repository?.full_name || ''),
      githubRepoId: String(payload?.repository?.id || ''),
      status: 'received'
    });
  } catch (err) {
    if (err.code === 11000) {
      return { duplicate: true, status: 'ignored' };
    }
    throw err;
  }

  if (eventName === 'ping') {
    await GitHubWebhookEvent.updateOne({ deliveryId }, { $set: { status: 'processed', processedAt: new Date() } });
    return { duplicate: false, status: 'processed', event: 'ping' };
  }

  const githubRepoId = String(payload?.repository?.id || '');
  const connectedRepos = githubRepoId
    ? await GitHubConnectedRepo.find({ githubRepoId }).lean()
    : [];

  if (connectedRepos.length === 0) {
    await GitHubWebhookEvent.updateOne({ deliveryId }, { $set: { status: 'ignored', processedAt: new Date() } });
    return { duplicate: false, status: 'ignored', reason: 'repo_not_connected' };
  }

  for (const repo of connectedRepos) {
    if (eventName === 'issues' && payload?.issue) {
      const item = payload.issue;
      const mapped = await GitHubObjectMapping.findOneAndUpdate(
        { repo: repo._id, objectType: 'issue', githubId: String(item.id) },
        {
          $set: {
            project: repo.project,
            githubNumber: Number(item.number),
            htmlUrl: item.html_url || '',
            title: String(item.title || '').slice(0, 500),
            state: String(item.state || 'open'),
            authorLogin: item.user?.login || 'unknown',
            authorAvatar: item.user?.avatar_url || '',
            labels: (item.labels || []).map(l => (typeof l === 'string' ? l : l.name)).filter(Boolean).slice(0, 15),
            eventTimestamp: item.updated_at ? new Date(item.updated_at) : new Date(),
            lastOrigin: 'github',
            lastSyncedAt: new Date()
          }
        },
        { upsert: true, returnDocument: 'after' }
      );

      // Loop-safe bidirectional status update on linked WorkspaceIssue
      if (mapped.workspaceIssue && (payload.action === 'closed' || payload.action === 'reopened')) {
        await WorkspaceIssue.updateOne(
          { _id: mapped.workspaceIssue, project: repo.project },
          {
            $set: {
              status: payload.action === 'closed' ? 'done' : 'todo',
              statusCategory: payload.action === 'closed' ? 'done' : 'todo'
            },
            $inc: { version: 1 }
          }
        );
      }
      emitWorkspaceEvent(repo.project, 'github:webhook', { eventName, repoId: String(repo._id), number: item.number });
    } else if (eventName === 'pull_request' && payload?.pull_request) {
      const pr = payload.pull_request;
      await GitHubObjectMapping.findOneAndUpdate(
        { repo: repo._id, objectType: 'pull_request', githubId: String(pr.id) },
        {
          $set: {
            project: repo.project,
            githubNumber: Number(pr.number),
            htmlUrl: pr.html_url || '',
            title: String(pr.title || '').slice(0, 500),
            state: pr.merged ? 'merged' : String(pr.state || 'open'),
            authorLogin: pr.user?.login || 'unknown',
            authorAvatar: pr.user?.avatar_url || '',
            branch: pr.head?.ref || '',
            eventTimestamp: pr.updated_at ? new Date(pr.updated_at) : new Date(),
            lastOrigin: 'github',
            lastSyncedAt: new Date()
          }
        },
        { upsert: true }
      );
      emitWorkspaceEvent(repo.project, 'github:webhook', { eventName, repoId: String(repo._id), number: pr.number });
    } else if (eventName === 'push' && Array.isArray(payload?.commits)) {
      const branch = String(payload.ref || '').replace(/^refs\/heads\//, '');
      for (const c of payload.commits.slice(0, 20)) {
        await GitHubObjectMapping.findOneAndUpdate(
          { repo: repo._id, objectType: 'commit', githubId: String(c.id) },
          {
            $set: {
              project: repo.project,
              commitSha: String(c.id),
              htmlUrl: c.url || '',
              title: String(c.message || '').split('\n')[0].slice(0, 500),
              state: 'committed',
              authorLogin: c.author?.username || c.author?.name || 'unknown',
              branch,
              eventTimestamp: c.timestamp ? new Date(c.timestamp) : new Date(),
              lastOrigin: 'github',
              lastSyncedAt: new Date()
            }
          },
          { upsert: true }
        );
      }
      emitWorkspaceEvent(repo.project, 'github:webhook', { eventName, repoId: String(repo._id), branch });
    }
  }

  await GitHubWebhookEvent.updateOne({ deliveryId }, { $set: { status: 'processed', processedAt: new Date() } });
  return { duplicate: false, status: 'processed', event: eventName, affectedRepos: connectedRepos.length };
}

module.exports = {
  getOAuthConfig,
  sanitizeConnection,
  getConnectionStatus,
  buildOAuthStartUrl,
  completeOAuthFromClient,
  handleOAuthCallback,
  disconnectGitHub,
  listAccessibleRepos,
  listProjectConnectedRepos,
  connectRepositoryToProject,
  disconnectRepositoryFromProject,
  syncRepository,
  getProjectGitHubActivity,
  createGitHubIssueFromWorkspace,
  verifyWebhookSignature,
  handleWebhookEvent
};
