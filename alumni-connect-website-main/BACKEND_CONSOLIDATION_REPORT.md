# Alumnex Connect — Backend Consolidation Report (Phase 2)

> **Status:** Complete · **Branch:** `feat/zero-budget-architecture` · **Canonical Backend:** `https://alumnex-backend-backup.onrender.com`

---

## 1. Comparison of the Three Render Backend Services

All three Render services deploy **the exact same repository codebase** (`alumni-connect-website-main/backend/server.js`, 39 route modules, 22 services, 51 Mongoose models). There is **no code divergence** between separate directories — only **deployment-commit drift** and **environment-variable drift**.

| Dimension | `alumnex-backend-backup` (Canonical) | `alumnex-backend-2` (Replica 2) | `alumnex-backend-9y5t` (Replica 3) |
|---|---|---|---|
| Source codebase | `backend/server.js` | `backend/server.js` | `backend/server.js` |
| API routes (39) | Identical | Identical | Identical |
| Live HTTP status (`2026-12-29`) | HTTP `200` (commit `d4e7f040`) | **Critical HTTP `429`** | **Degraded HTTP `503`** |
| Socket.IO / Coord Redis | Live primary | Degraded / split | Degraded / split |
| Recommended action | **Keep active & deploy latest `master` (`fe89e91+`)** | **Suspend/park for rollback (do NOT delete)** | **Suspend/park for rollback (do NOT delete)** |

> **Why no code was deleted:** Keeping `alumnex-backend-2` and `alumnex-backend-9y5t` registered in `frontend/src/utils/api.js` (`KNOWN_PRODUCTION_BACKENDS`) and parked in Render preserves instant rollback without changing frontend compatibility or `render.yaml` CSP headers.

---

## 2. Existing Consolidation Hooks Verified in Code

Zero risky rewrites are required — the repository already supports canonical single-backend mode cleanly:

1. **`SINGLE_INSTANCE_MODE=true`** ([server.js](file:///e:/FSD%20LAB/Micro-project/alumni-connect-website-main/backend/server.js#L397)):
   - Signals `/api/health` that single-node mode is intentional (`coordinationStatus: 'single-instance'`).
   - Prevents false `degraded` status alerts when `SOCKET_REDIS_URL` is intentionally unset in single-instance zero-budget mode.
2. **`FLEET_BACKEND_URLS=https://alumnex-backend-backup.onrender.com`** ([fleetMonitorService.js](file:///e:/FSD%20LAB/Micro-project/alumni-connect-website-main/backend/services/fleetMonitorService.js#L77)):
   - Scopes `/admin` System Health monitoring to the single canonical backend.
   - Stops outbound health probes from hitting/waking sleeping free-tier replicas.
3. **Frontend Primary Routing** ([api.js](file:///e:/FSD%20LAB/Micro-project/alumni-connect-website-main/frontend/src/utils/api.js#L42-L46)):
   - `alumnex-backend-backup.onrender.com/api` is already index `0` in `KNOWN_PRODUCTION_BACKENDS`.
   - `probeAndSelectFastestBackend()` is **not** called automatically on page load, so sleeping replicas are not woken on normal traffic.
   - Reactive failover stays intact as a safety net while Replicas 2 & 3 remain available for rollback.

---

## 3. Preserved Capabilities Checklist

| Capability | Status Under Single Canonical Backend |
|---|---|
| All 39 REST API route modules (incl. Project Collaboration) | **Preserved 100%** |
| Dual cookie / Bearer auth, OAuth, RFC 6238 TOTP MFA, CSRF | **Preserved 100%** |
| Real-time Messaging & Presence (Socket.IO) | **Improved** (no split in-memory rooms across nodes) |
| LiveKit SFU & Twilio NTS TURN calling | **Preserved 100%** |
| Notifications (In-app, Web Push VAPID, FCM, Brevo email) | **Preserved 100%** |
| Cron jobs (`engagement`, `activityReminder`, `calendarWatch`) | **Improved** (zero multi-node lock contention) |
| Render Free Hours Budget (`750 hrs/mo`) | **Fits inside budget** (`~730 hrs/mo` vs `~2,190 hrs/mo`) |

---

## 4. Safe Manual Cutover Steps (No Automatic Production Changes)

1. Confirm `alumnex-backend-backup` has all required production env vars (`MONGODB_URI`, `JWT_SECRET`, `ENCRYPTION_KEY`, OAuth, Cloudinary, Brevo, LiveKit/Twilio) matching the latest `master`.
2. Set on `alumnex-backend-backup` in the Render dashboard:
   - `SINGLE_INSTANCE_MODE=true`
   - `FLEET_BACKEND_URLS=https://alumnex-backend-backup.onrender.com`
3. Deploy latest `master` (`fe89e91+`) to `alumnex-backend-backup` and verify `/api/health/ready` returns HTTP `200` and `/api/health` reports `status: "ok"`, `coordinationStatus: "single-instance"`.
4. **Leave Replicas 2 & 3 suspended (NOT deleted)** for rollback. Resume only if primary experiences a sustained outage.
5. **Rollback:** Unset `SINGLE_INSTANCE_MODE` and restore `FLEET_BACKEND_URLS` to all 3 URLs after resuming Replicas 2 & 3.
