# Alumnex Connect — Rollback & Recovery Guide (Phase 10)

> **Date:** 2026-12-29
> **Branch:** `feat/zero-budget-architecture`
> **Golden Rule:** Never delete standby backends, never reset Redis, never wipe MongoDB, and never deploy unverified changes during an incident.

---

## 1. Per-Phase Git Rollback Reference

All Zero-Budget Architecture changes were committed independently on `feat/zero-budget-architecture` (branched from `master` at `fe89e91`), so any single phase can be reverted cleanly with `git revert <sha>`:

| Phase | Commit | Change Type | Rollback Impact |
|---|---|---|---|
| Phase 1 | `46d9071` | Docs only (`ZERO_BUDGET_ARCHITECTURE_AUDIT.md`) | None |
| Phase 2 | `25bdb90` | Docs only (`BACKEND_CONSOLIDATION_REPORT.md`) | None |
| Phase 3 | `1c6cf62` | `SocketContext.js` (removed duplicate `400ms` `get:users:online`) | Restores second presence emit |
| Phase 4 | `9fd3f9d` | Docs only (`REDIS_OPTIMIZATION_REPORT.md`) | None |
| Phase 5 | `953dd3a` | `Notification.js` TTL index + report | Reverts schema option; see §3 for Atlas |
| Phase 6 | `b08440a` | New additive `NotificationOutbox` model/processor/test + doc | No live hot path modified; safe to revert |
| Phase 7 | `4418f49` | Docs only (`SOCKET_IO_SCALING_REPORT.md`) | None |
| Phase 8 | `48fde3f` | Docs only (`ZERO_COST_DEPLOYMENT_GUIDE.md`) | None |
| Phase 9 | `5d20ca4` | `scripts/load/*` + report | None |

To abort the entire branch before merging to `master`:
```bash
git checkout master
```
Nothing on `master` or `origin/master` is modified until you explicitly merge and push.

---

## 2. Backend Service Failover Rollback

The two standby Render services (`alumnex-backend-2` and `alumnex-backend-9y5t`) remain deployed for cold rollback:
1. If canonical `alumnex-backend-backup` fails a deploy, roll back directly in the Render dashboard to the previous working commit SHA.
2. Do **not** delete `alumnex-backend-2` or `alumnex-backend-9y5t` until you have confirmed canonical stability over multiple weeks.
3. Because `frontend/src/utils/api.js` lists all 3 backends in `KNOWN_PRODUCTION_BACKENDS` with `alumnex-backend-backup` at index `0`, clients fail over automatically if a backend returns persistent network/5xx errors.

---

## 3. Database & TTL Index Rollback (Phase 5)

- `Notification.js` declares `expiresAt: 1` with `{ expireAfterSeconds: 0 }`.
- If you applied `collMod` on production Atlas and ever need to pause automatic TTL deletion without dropping the index:
  ```js
  db.runCommand({
    collMod: 'notifications',
    index: {
      keyPattern: { expiresAt: 1 },
      expireAfterSeconds: 2147483647 // effectively pauses deletion without rebuilding index
    }
  });
  ```
- **Note:** TTL deletions are permanent for documents already purged; always verify `expiresAt` values before applying `collMod` in production.

---

## 4. Redis & Socket.IO Incident Recovery

- ** symptom: `NOPERM` / `READONLY` in `/api/health?fresh=true`**
  - Root cause: `SOCKET_REDIS_URL` or `REDIS_URL` uses a read-only (`_ro`) ACL user.
  - Fix: Swap to the standard read-write RESP URL, restart the backend service, re-verify once with `/api/health?fresh=true`.
- **Symptom: Redis temporarily unreachable**
  - `cache.js` falls back to MongoDB transparently.
  - `coordinationRedis.js` falls back to local presence + fail-open notification dedup, then automatically flushes local sessions back on `ready`.
  - If running strictly 1 backend, setting `SINGLE_INSTANCE_MODE=true` and leaving `SOCKET_REDIS_URL` unset removes adapter dependency immediately.

---

## 5. Notification Outbox Recovery (Phase 6)

- **Stale `processing` jobs after crash:** Automatically recovered by `claimNextBatch` once `lockedAt <= now - 5 min`.
- **Dead-letter replay (`status: 'dead'`):** After resolving an upstream provider outage (SMTP/FCM/VAPID), requeue safely with:
  ```js
  await NotificationOutbox.updateMany(
    { status: 'dead' },
    { $set: { status: 'pending', attempts: 0, nextAttemptAt: new Date(), lastError: null } }
  );
  ```

---

## 6. Post-Incident Verification Checklist

1. `GET /api/health/live` → `200 OK`
2. `GET /api/health?fresh=true` → MongoDB `connected`, Redis `healthy` (single check, do not poll)
3. Login + `/api/auth/me` works with dual cookie/Bearer auth
4. Socket.IO connects once and receives presence + DM events
5. Confirm no secrets, `.env*` files, or credentials appeared in logs or Git diffs
