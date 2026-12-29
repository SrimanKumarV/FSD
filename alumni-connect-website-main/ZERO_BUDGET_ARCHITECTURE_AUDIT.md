# Alumnex Connect — Zero-Budget Distributed Architecture Audit (Phase 1)

> **Status:** Read-only audit complete · **Base Commit:** `fe89e91` (`master`) · **Branch:** `feat/zero-budget-architecture`  
> **Safety Note:** No production services, MongoDB Atlas data, Redis instances, Render configs, or environment secrets were modified or accessed during this audit.

---

## 1. Executive Summary & Canonical Backend Verdict

All three independently deployed Render backend services share **one identical codebase** (`backend/server.js`):

| Service | Role | URL | Observed Live Status (`2026-12-29`) |
|---|---|---|---|
| **Primary Backend (Backup)** | **Canonical Backend** | `https://alumnex-backend-backup.onrender.com` | Degraded (HTTP `200`, running stale `d4e7f040`) |
| **Backend Replica 2** | Redundant Replica | `https://alumnex-backend-2.onrender.com` | **Critical (HTTP `429`)** |
| **Backend Replica 3** | Redundant Replica | `https://alumnex-backend-9y5t.onrender.com` | **Degraded (HTTP `503`)** |

### Why 3 Free Render Backends Fail Zero-Budget Economics
- Render Free workspaces share **750 instance-hours/month** across all free web services (`1 month ≈ 730 hours`).
- Keeping **3** always-awake services consumes up to **`2,190 hours/month`** (nearly **3× over budget**), while **1 canonical backend** fits inside **750 hours/month** at **\$0/month**.
- Splitting traffic across 3 free instances **triples** MongoDB Atlas connection pool demand (`3 × maxPoolSize:10`), **triples** Redis connection counts (`3 × 4 = 12` sockets), splits Socket.IO users across isolated adapters when `SOCKET_REDIS_URL` is degraded, and amplifies `429`/`503` failover churn.

---

## 2. Full Stack Component Inventory (Verified from Codebase)

| Layer | File(s) | Current Implementation | Audit Assessment |
|---|---|---|---|
| **Express API** | `backend/server.js` | Express `4.22.3`, `helmet`, `compression`, `cors`, `csrf`, `mongoSanitize`, `hpp`, `rateLimit` (`max: 5000`/15m/IP), 39 route modules | Solid security posture; `express-rate-limit` is **in-memory per process** (drift across 3 nodes). |
| **MongoDB Atlas** | `backend/config/db.js`, `middleware/dbReady.js` | Mongoose `9.13.4`, `maxPoolSize: 10`, `minPoolSize: 0`, `maxIdleTimeMS: 60000`, `family: 4`, HTTP `503` fast-fail guard | Pool config is well tuned for Atlas M0. Needs TTL index on `Notification.expiresAt` and `{ new: true }` migration (33 occurrences). |
| **Redis Cache** | `backend/utils/cache.js` | `redis: ^6.4.0` using `REDIS_URL`, memory fallback in dev/test, Lua `releaseLock` | Opens 1 persistent socket per backend. |
| **Coord Redis** | `backend/utils/coordinationRedis.js` | `redis: ^6.4.0` using `SOCKET_REDIS_URL` + `@socket.io/redis-adapter` | Opens up to **3 persistent sockets** (`coordClient`, `pubClient`, `subClient`) per backend; live status reported **Critical (`Adapter Sync: Not verified`)**. |
| **Socket.IO** | `backend/socket/socketHandler.js`, `frontend/src/contexts/SocketContext.js` | `socket.io: ^4.8.4`, single client socket per session, exponential backoff (`1s → 10s`), `websocket` + `polling` | Good base. Minor waste: `SocketContext.js` emits `get:users:online` **twice** on every connect (immediate + `400ms` timer). |
| **Background Jobs** | `backend/jobs/engagementCron.js`, `activityReminderCron.js`, `calendarWatchRenewalCron.js` | 6 `cron.schedule(...)` tasks guarded by `coordinationRedis.acquireLock` | Good lock discipline. Missing durable **MongoDB outbox** for notifications/emails (fire-and-forget promises drop on spin-down/OOM). |
| **LiveKit / WebRTC** | `backend/routes/calls.js`, `frontend/src/contexts/CallContext.js` | Native 1:1 WebRTC + Twilio NTS TURN + LiveKit SFU group calls | Operational in live check; keep unchanged. |
| **External APIs** | `aiHelper.js`, `devStatsFetcher.js`, Cloudinary, Brevo, FCM, Google OAuth | Groq primary → Gemini failover → heuristic fallback; Cloudinary CDN; VAPID + FCM | Properly isolated; `NODE_ENV=production` timeouts prevent request pileups. |
| **Frontend & CSP** | `frontend/src/App.js`, `frontend/src/utils/api.js`, `render.yaml` | React 18.2, CRA/Webpack, route-level `React.lazy` + `Suspense`, React Query (`staleTime: 2h`, `refetchOnWindowFocus: false`) | Excellent baseline. Main JS gzipped is `220.76 kB` (`fe89e91` verified build). |

---

## 3. Identified Bottlenecks & Resource Gaps

1. **Duplicate Free-Tier Deployments & Drift (High):** 3 Render services running the same code cause deploy skew (`d4e7f040` vs `fe89e91`), `429` rate limits (Replica 2), `503` readiness failures (Replica 3), and broken cross-instance Socket.IO sync.
2. **Duplicate Redis Connections (High):** `cache.js` (`REDIS_URL`) + `coordinationRedis.js` (`SOCKET_REDIS_URL`) can maintain **4 Redis sockets per node** (**12 sockets** across 3 nodes) across separate free Redis endpoints.
3. **No Durable Notification Outbox (Medium):** `notificationDispatcher.js` executes async side effects in-process without a durable MongoDB outbox, risking dropped pushes/emails during Render Free spin-down or 512 MB restarts.
4. **Missing TTL Index on `Notification` (Medium):** `Notification.js` indexes `{ expiresAt: 1 }` *without* `{ expireAfterSeconds: 0 }`, relying on a 12-hour cron cleanup. (`Message`, `MfaChallenge`, `MfaRecoveryRequest`, `SecurityEvent`, `TrustedDevice`, and `UserSession` already use native TTL indexes.)
5. **Duplicate `get:users:online` Emit on Connect (Low):** `SocketContext.js` fires `get:users:online` immediately on connect and again `400ms` later, doubling reconnect presence read load.
6. **33 Deprecated Mongoose 9 `{ new: true }` Calls (Low/Tech Debt):** Tracked in Project Collaboration issue `AC-21`.
7. **Unmeasured 1,000 Concurrent-User Target:** Without controlled k6 + Socket.IO load benchmarks (Phase 9), **1,000 concurrent authenticated active users MUST NOT be promised on a single 512 MB Render Free service**. Realistic free-tier validation should step through `50 → 100 → 250 → 500 → 1,000` users in an isolated environment and record exact saturation limits.

---

## 4. Recommended Zero-Budget Target Architecture

- **1 canonical backend service** (`alumnex-backend-backup`, updated to `fe89e91+`), keeping Replicas 2 & 3 parked/rollback-only without deletion.
- **1 shared Redis-compatible instance** (optional single-node mode skips Pub/Sub overhead when `SINGLE_INSTANCE_MODE=true`; keep `SOCKET_REDIS_URL` adapter ready for horizontal scale-out).
- **MongoDB Atlas (existing cluster):** add native TTL index on `Notification.expiresAt`, keep `minPoolSize: 0`, `maxPoolSize: 10`, `.lean()`, projections, and pagination.
- **MongoDB-backed Outbox (`NotificationOutbox`):** small bounded batch processor inside the canonical backend process with idempotency, exponential backoff, and dead-letter status.
- **Cloudflare Free** for static assets/DNS/edge protection (never caching authenticated `/api/*` responses).

---

## 5. Phased Implementation Plan (Zero Destructive Production Changes)

| Phase | Deliverable | Scope |
|---|---|---|
| **Phase 1** | `ZERO_BUDGET_ARCHITECTURE_AUDIT.md` | **Done (this document)** |
| **Phase 2** | `BACKEND_CONSOLIDATION_REPORT.md` | Canonical single-backend mode config (`SINGLE_INSTANCE_MODE` safe defaults), preserve failover URLs for rollback |
| **Phase 3** | Resource & Memory Optimization | Remove double `get:users:online` emit, tune rate-limiter & memory hygiene |
| **Phase 4** | `REDIS_OPTIMIZATION_REPORT.md` | Single-Redis endpoint compatibility + graceful fallback |
| **Phase 5** | `MONGODB_OPTIMIZATION_REPORT.md` | Native TTL index on `Notification.expiresAt` + index audit |
| **Phase 6** | `BACKGROUND_PROCESSING_DESIGN.md` | Durable MongoDB-backed `NotificationOutbox` model + bounded batch worker |
| **Phase 7** | `SOCKET_IO_SCALING_REPORT.md` | Room-based broadcasts, reconnect backoff & presence audit |
| **Phase 8** | `ZERO_COST_DEPLOYMENT_GUIDE.md` | Cloudflare Free DNS/CDN rules + frontend checklist |
| **Phase 9** | `PERFORMANCE_BENCHMARK_REPORT.md` | Controlled local/staging k6 + Socket.IO harness (`50 → 1,000` users) |
| **Phase 10** | `FUTURE_HORIZONTAL_SCALING_GUIDE.md` & `ROLLBACK_AND_RECOVERY_GUIDE.md` | Scale-out playbook & rollback runbook |
