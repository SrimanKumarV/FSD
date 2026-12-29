# Alumnex Connect — Complete GitHub Integration Report

> **Date:** 2026-12-29
> **Scope:** Real OAuth (CSRF + PKCE S256), repository discovery & selection, distributed-locked incremental sync, HMAC-SHA256 webhooks with deduplication, bidirectional issue linking, and native Project Collaboration UI.

---

## 1. Architecture Audit & Reused Infrastructure

Reused existing Alumnex Connect systems (zero duplicate auth, DB, or Redis instances):
- **Encryption:** `backend/utils/encryption.js` (AES-256-GCM authenticated encryption)
- **Crypto helpers:** `backend/utils/cryptoTokens.js` (`sha256Hex`, `timingSafeEqualStr`, `generateOpaqueToken`)
- **Multi-server coordination:** `backend/utils/coordinationRedis.js` (`acquireLock`/`releaseLock`)
- **Short-lived OAuth state cache:** `backend/utils/cache.js` (TTL `600s`)
- **Real-time events:** `backend/utils/workspaceRealtime.js` (`emitWorkspaceEvent`)
- **Project RBAC & activity log:** `workspacePermissionService.js`, `workspaceProjectService.js`
- **Existing models:** `User`, `WorkspaceProject`, `WorkspaceIssue`, `WorkspaceActivity`

---

## 2. Files Created & Modified

### Backend
- **Models:**
  - `backend/models/GitHubConnection.js` (`encryptedAccessToken` has `select: false`)
  - `backend/models/GitHubConnectedRepo.js` (unique `{ project, githubRepoId }`)
  - `backend/models/GitHubObjectMapping.js` (unique `{ repo, objectType, githubId }`, `lastOrigin` loop guard)
  - `backend/models/GitHubWebhookEvent.js` (unique `deliveryId`, 30-day TTL index)
- **Service & Routes:**
  - `backend/services/githubIntegrationService.js`
  - `backend/routes/githubIntegration.js` (mounted at `/api/github`)
- **Modified:**
  - `backend/server.js` (`req.rawBody` capture on `/api/github/webhook` for exact HMAC verification + route mount)
- **Tests:**
  - `backend/tests/githubIntegration.test.js`

### Frontend
- **Created:**
  - `frontend/src/pages/projects/collab/components/GitHubIntegrationView.js`
- **Modified:**
  - `frontend/src/pages/projects/collab/constants/workspaceConstants.js` (added `GitHub` sidebar link)
  - `frontend/src/pages/projects/collab/services/workspaceApi.js` (added `/api/github/*` client helpers)
  - `frontend/src/pages/projects/collab/ProjectCollaborationWorkspace.js` (lazy route for `section === 'github'`)

---

## 3. API Endpoints (`/api/github`)

| Method | Path | Purpose | Auth / Guard |
|---|---|---|---|
| `GET` | `/api/github/status` | Connection status & env readiness (never leaks secrets) | `protect` |
| `GET` | `/api/github/oauth/start` | Returns official GitHub OAuth URL with CSRF `state` + PKCE `S256` | `protect` |
| `GET` | `/api/github/oauth/callback` | Validates state, exchanges code, encrypts token | Callback |
| `POST` | `/api/github/disconnect` | Clears stored encrypted token | `protect` |
| `GET` | `/api/github/repos` | Lists accessible repos (search, owner, visibility, pagination) | `protect` |
| `GET` | `/api/github/projects/:projectId/repos` | Lists repos connected to a project | Member RBAC |
| `POST` | `/api/github/projects/:projectId/repos` | Connects selected repo | Admin/Manager |
| `DELETE` | `/api/github/projects/:projectId/repos/:repoId` | Disconnects repo | Admin/Manager |
| `POST` | `/api/github/projects/:projectId/repos/:repoId/sync` | Distributed-locked incremental sync | Member RBAC + Redis lock |
| `GET` | `/api/github/projects/:projectId/activity` | Commits, issues, PRs, releases, Actions & contributors | Member RBAC |
| `POST` | `/api/github/projects/:projectId/issues/:issueId/link` | Creates & links a GitHub issue from a WorkspaceIssue | Member RBAC |
| `POST` | `/api/github/webhook` | Processes `ping`, `issues`, `pull_request`, `push` events | HMAC-SHA256 + `deliveryId` dedup |

---

## 4. Required Environment Variable Names (Values Omitted)

Configure on your backend service(s) **before** using live GitHub OAuth & Webhooks:
- `GITHUB_CLIENT_ID` — GitHub OAuth App Client ID
- `GITHUB_CLIENT_SECRET` — GitHub OAuth App Client Secret
- `GITHUB_OAUTH_CALLBACK_URL` — e.g. `https://<backend-host>/api/github/oauth/callback`
- `GITHUB_WEBHOOK_SECRET` — Random shared secret configured in GitHub Webhook settings
- `ENCRYPTION_KEY` — Existing persistent 32-byte key required across all instances so AES-256-GCM tokens decrypt identically on every node
- `FRONTEND_URL` — Allowed redirect origin after OAuth callback

**Requested OAuth Scopes:** `read:user`, `repo` (only user-selected repositories are connected), `read:org`.

**Webhook Endpoint:** `POST https://<backend-host>/api/github/webhook` (`application/json`, events: `issues`, `pull_request`, `push`).

---

## 5. Security & Known Limitations

- Tokens are stored encrypted via AES-256-GCM with `select: false` and never returned in API responses or frontend bundles.
- Webhook signatures are validated over raw request bytes with constant-time comparison (`timingSafeEqualStr`).
- Distributed Redis lock (`lock:github:sync:<repoId>`) prevents concurrent sync storms across multiple Render backends.
- **Manual step required for live GitHub OAuth:** Register a GitHub OAuth App (or GitHub App) with the callback URL above and set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `GITHUB_WEBHOOK_SECRET` in Render env settings. Until then, `/api/github/oauth/start` cleanly fails closed with `503 GITHUB_OAUTH_NOT_CONFIGURED` and the UI displays an honest setup notice.
