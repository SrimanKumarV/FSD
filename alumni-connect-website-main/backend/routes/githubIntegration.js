const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { requireDatabaseReady } = require('../middleware/dbReady');
const gh = require('../services/githubIntegrationService');

function sendError(res, err, fallback = 'GitHub integration error') {
  const status = err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
  return res.status(status).json({
    success: false,
    code: err.code || null,
    message: status < 500 ? err.message : fallback
  });
}

// Connection status (never leaks credentials)
router.get('/status', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.getConnectionStatus(req.user._id || req.user.id);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to read GitHub connection status.');
  }
});

// Start official GitHub OAuth flow (CSRF state + PKCE S256)
router.get('/oauth/start', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.buildOAuthStartUrl(req.user._id || req.user.id, req.query.projectKey || '');
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to start GitHub authorization.');
  }
});

// Official GitHub OAuth callback (used if GITHUB_OAUTH_CALLBACK_URL explicitly points at backend)
router.get('/oauth/callback', requireDatabaseReady, async (req, res) => {
  try {
    const redirectUrl = await gh.handleOAuthCallback({
      code: req.query.code,
      state: req.query.state,
      error: req.query.error,
      errorDescription: req.query.error_description
    });
    return res.redirect(redirectUrl);
  } catch (err) {
    const fallback = `${gh.getOAuthConfig().frontendUrl}/project-collaboration?github=error&reason=callback_exception`;
    return res.redirect(fallback);
  }
});

// Shared frontend callback completion (reuses existing GitHub Login OAuth App callback at /login)
router.post('/oauth/complete', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.completeOAuthFromClient({
      userId: req.user._id || req.user.id,
      code: req.body?.code,
      state: req.body?.state,
      error: req.body?.error,
      errorDescription: req.body?.errorDescription || req.body?.error_description
    });
    return res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to complete GitHub authorization.');
  }
});

// Disconnect account securely
router.post('/disconnect', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.disconnectGitHub(req.user._id || req.user.id);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to disconnect GitHub account.');
  }
});

// Discover accessible repositories
router.get('/repos', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.listAccessibleRepos(req.user._id || req.user.id, {
      search: req.query.search,
      owner: req.query.owner,
      visibility: req.query.visibility,
      page: req.query.page,
      perPage: req.query.perPage
    });
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to load GitHub repositories.');
  }
});

// Project-scoped connected repositories
router.get('/projects/:projectId/repos', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.listProjectConnectedRepos(req.params.projectId, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to load connected repositories.');
  }
});

router.post('/projects/:projectId/repos', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.connectRepositoryToProject(req.params.projectId, req.body || {}, req.user);
    res.status(201).json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to connect repository.');
  }
});

router.delete('/projects/:projectId/repos/:repoId', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.disconnectRepositoryFromProject(req.params.projectId, req.params.repoId, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to disconnect repository.');
  }
});

router.post('/projects/:projectId/repos/:repoId/sync', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.syncRepository(req.params.projectId, req.params.repoId, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to synchronize repository.');
  }
});

router.get('/projects/:projectId/activity', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.getProjectGitHubActivity(req.params.projectId, {
      objectType: req.query.objectType,
      repoId: req.query.repoId,
      search: req.query.search,
      limit: req.query.limit
    }, req.user);
    res.json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to load GitHub activity.');
  }
});

router.post('/projects/:projectId/issues/:issueId/link', protect, requireDatabaseReady, async (req, res) => {
  try {
    const data = await gh.createGitHubIssueFromWorkspace(
      req.params.projectId,
      req.params.issueId,
      req.body?.repoId,
      req.user
    );
    res.status(data.alreadyLinked ? 200 : 201).json({ success: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Unable to link issue to GitHub.');
  }
});

// GitHub Webhook receiver (protected by HMAC-SHA256 signature verification)
router.post('/webhook', requireDatabaseReady, async (req, res) => {
  try {
    const signature = req.get('x-hub-signature-256');
    const deliveryId = req.get('x-github-delivery');
    const eventName = req.get('x-github-event');

    if (!gh.verifyWebhookSignature(req.rawBody, signature)) {
      return res.status(401).json({ success: false, message: 'Invalid webhook signature.' });
    }

    const result = await gh.handleWebhookEvent({
      deliveryId,
      eventName,
      payload: req.body || {}
    });
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Unable to process webhook event.');
  }
});

module.exports = router;
