# Phase 13 — Infrastructure Audit & Migration Plan

**Repository:** `https://github.com/SrimanKumarV/FSD` (`alumni-connect-website-main/`)  
**Feature Branch:** `feature/complete-communication-system` (at commit `138812f`)  
**Audit Date:** 2026-12-20  
**Policy:** Read-only inspection only. Zero production configuration changes, deletions, or merges have been performed.

---

## 1. Current Git, Code & Live Render Deployment Status

### 1.1 Branch & Code State
- Local active branch: `feature/complete-communication-system` at `138812f`.
- All 8 communication docs under `docs/` are verified present: `COMMUNICATION_SYSTEM_AUDIT.md`, `COMMUNICATION_ARCHITECTURE.md`, `MESSAGING_IMPLEMENTATION.md`, `WEBRTC_CALLING_IMPLEMENTATION.md`, `GROUP_CALL_IMPLEMENTATION.md`, `COMMUNICATION_SECURITY.md`, `COMMUNICATION_TEST_PLAN.md`, `COMMUNICATION_DEPLOYMENT.md`.
- Baseline tests recorded on `138812f`: Backend Jest `20/20` suites (`238/238`), Frontend Jest `11/11` suites (`31/31`), Frontend ESLint `0` errors/warnings, Frontend production build succeeded.

### 1.2 Live Render Service Probes (`2026-12-20T16:05Z`)

| Service Role | Live URL | HTTP Status | Node | MongoDB | Redis (`mode` / `keysCount` / `latencyMs`) | `/api/calls/ice-config` |
|---|---|---|---|---|---|---|
| **Static Frontend** | `https://alumnex-connect.onrender.com/` | `200` | N/A | N/A | N/A | CSP `<meta>` includes all 3 backends + `*.metered.ca` + `*.livekit.cloud`; bundle `main.4d0325d9.js` |
| **Backend 1 (Primary)** | `https://alumnex-backend-backup.onrender.com` | `200` | `v24.14.1` | `healthy` (`readyState: 1`) | `redis`, `configured: true`, `connected: true`, `keysCount: 18`, `1 ms` | `401 Unauthorized` (route mounted) |
| **Backend 2 (Replica)** | `https://alumnex-backend-2.onrender.com` | `200` | `v24.14.1` | `healthy` (`readyState: 1`) | `redis`, `configured: true`, `connected: true`, `keysCount: 16`, `1 ms` | `401 Unauthorized` (route mounted) |
| **Backend 3 (Replica)** | `https://alumnex-backend-9y5t.onrender.com` | `200` | `v24.14.1` | `healthy` (`readyState: 1`) | `redis`, `configured: true`, `connected: true`, `keysCount: 15`, `2 ms` | `401 Unauthorized` (route mounted) |

> **Direct Proof of Separate Redis Instances:** Probing all 3 healthy backends within 1 second returned three different Redis `keysCount` values (`18`, `16`, and `15`). This confirms the 3 backend servers are each connected to an independent Redis instance rather than a shared Redis cluster.

---

## 2. Redis Architecture & Workload Audit

### 2.1 How Redis Is Currently Configured in Code
- `backend/utils/cache.js`: Creates a single `redis` client from `process.env.REDIS_URL || 'redis://127.0.0.1:6379'` (`useRealRedis = process.env.NODE_ENV === 'production' || process.env.REDIS_URL`). Falls back to an in-memory `Map` (`mockCache`) in non-production environments without `REDIS_URL`.
- `backend/server.js:60-71`: Creates `pubClient = cache.client.duplicate()` and `subClient = cache.client.duplicate()`, connecting both to `@socket.io/redis-adapter`.

### 2.2 Complete Redis Workload Inventory Across Backend Modules

| Workload | Code Locations | Current Redis Impact With 3 Separate Redises | Must Be Shared? |
|---|---|---|---|
| **Socket.IO Pub/Sub Adapter** | `backend/server.js:48-71` | **Broken cross-instance routing (Split-Brain):** Events emitted on Backend 1 do not reach sockets connected to Backend 2 or 3. | **YES (Mandatory)** |
| **Real-Time Presence (`active_users` hash)** | `backend/socket/socketHandler.js:112-138, 882-958` | Users connected to Backend 2 are invisible to `users:online` & presence checks on Backend 1/3. | **YES (Mandatory)** |
| **Cron Distributed Locks & Dedup** | `backend/jobs/activityReminderCron.js` (`acquireLock`, `setNX`), `services/notificationDispatcher.js:176` (`notif:dedup:*`) | All 3 instances run cron jobs (`server.js:345`) and can acquire independent locks on 3 separate Redis instances, risking duplicate reminder dispatches. | **YES (Strongly Recommended)** |
| **Managed TURN Credential Cache** | `backend/routes/calls.js:48-60` (`turn:metered:ephemeral`) | Each backend caches its own copy every 30 min (~3x Metered API calls); harmless but shares cleaner if unified. | Optional (Nice to share) |
| **HTTP / API Data Caches** | `routes/contests.js`, `routes/events.js`, `routes/googleCalendar.js`, `services/activityService.js`, `services/calendarSyncService.js`, `services/jobService.js` | Per-node cache duplication + asymmetric cache invalidation when writes hit Backend 1 while reads hit Backend 2. | Helpful to share (ephemeral TTL keys) |
| **Rate Limiters & Call Throttles** | `backend/middleware/rateLimiters.js`, `socketHandler.js:16-29` | Currently use per-process `MemoryStore` / JS `Map` (not stored in Redis). | Currently not on Redis |
| **Auth Sessions** | `middleware/auth.js` | Stateless `HS256` JWTs (`Authorization: Bearer` / `token` cookie). Not stored in Redis. | N/A |

### 2.3 Code Gaps Found During Redis Audit
1. **Broken Health Check (`backend/services/incidentService.js:287`)**: Evaluates `Boolean(global.redisClient?.isReady !== false)`. Because `global.redisClient` is never assigned anywhere, `undefined !== false` always returns `true` even if Redis fails.
2. **Coupled Socket vs. Cache Client (`backend/server.js:60-71` & `utils/cache.js`)**: No dedicated `SOCKET_REDIS_URL` support exists yet if you want to keep existing per-node HTTP caches untouched while coordinating Socket.IO across instances.
3. **Missing Redis Reconnect/Adapter Diagnostics**: `server.js` does not attach `reconnecting` / `ready` telemetry or expose `socketAdapter` status in `/api/health`.

### 2.4 Recommended Safest Redis Migration Plan (Zero Data Loss, Non-Destructive)

- **Option A — Dedicated Coordination Redis (`SOCKET_REDIS_URL`) [Zero Risk to Existing Redises]:**
  - Add code support for an optional `SOCKET_REDIS_URL` (with `REDIS_URL` as fallback if unset) powering `@socket.io/redis-adapter`, `active_users` presence, `notif:dedup:*`, and cron `acquireLock`.
  - Keep the 3 existing Render Redis instances (`REDIS_URL`) untouched on each backend for independent HTTP data caching.
  - Provision (or select one existing/new external/Render Redis URL as) the single shared `SOCKET_REDIS_URL` on all 3 Render backends.
  - **Rollback:** Unset `SOCKET_REDIS_URL`; servers revert immediately to prior `REDIS_URL` behavior.
- **Option B — Consolidate `REDIS_URL` to One Shared Redis Deployment [Simpler Ops, Eliminates Stale Cross-Node Cache]:**
  - All data currently in the 3 Redis instances (`external_contests`, `events:*`, `activity:*`, `active_users`, locks) is **ephemeral TTL cache/presence data** — MongoDB Atlas holds all permanent user, message, call, and group data.
  - Designate one primary shared Redis instance (or a single upgraded shared Render Key Value / Upstash Redis), update `REDIS_URL` on the 2 replica backends to match it, and leave old Redis instances intact as warm standby until verified before ever deleting them.
  - **Rollback:** Restore the previous `REDIS_URL` values on Backend 2 and Backend 3 from Render env backup.

> **Approval Needed Before Action:** Per Phase 13 policy, no Render `REDIS_URL` / `SOCKET_REDIS_URL` values will be changed until you confirm whether you prefer **Option A (`SOCKET_REDIS_URL`)** or **Option B (Shared `REDIS_URL`)** and supply/configure the target Render Redis URL in Render Dashboard.

---

## 3. TURN Server Architecture Audit & Recommendation

### 3.1 Existing Backend & Frontend Status
- `backend/routes/calls.js` implements `GET /api/calls/ice-config` with `Cache-Control: no-store`, JWT auth (`protect`), and 3 provider modes:
  1. `coturn-hmac-ephemeral` (`TURN_URLS`, `TURN_SHARED_SECRET`, `TURN_TTL_SECONDS`) -> HMAC-SHA1 `use-auth-secret` time-limited credentials.
  2. `metered-ephemeral-api` (`METERED_DOMAIN`, `METERED_API_KEY`) -> Server-side REST fetch cached 30 min; secrets hidden from client.
  3. `server-managed-turn` (`TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`).
  4. Fallback: `stun-only` (Google + Cloudflare public STUN).
- `frontend/src/contexts/CallContext.js` fetches `/calls/ice-config` before peer creation and displays `TURN` shield status in `VideoCallOverlay.js`.
- **Current Environment Gap:** `TURN_*` and `METERED_*` are empty/unset in local `backend/.env`; Render env configuration is unverified/unconfigured until relay candidates are observed.

### 3.2 Option Comparison: Coturn (Self-Hosted) vs. Metered (Managed TURN)

| Criterion | Option A: Self-Hosted Coturn (VPS) | Option B: Metered Managed TURN |
|---|---|---|
| **Setup Complexity** | Medium-High (VPS, static IP, TLS certs for TURNS `:5349`, firewall UDP/TCP ports `3478`, `5349`, `49152-65535`, `coturn` systemd config) | **Low** (Create account, copy `METERED_DOMAIN` + `METERED_API_KEY` into Render env vars) |
| **Cost** | ~\$6–\$12/mo fixed VPS (e.g., Hetzner/DigitalOcean) with generous 1–20 TB/mo bandwidth | Free tier quota (~20–50 GB/mo free, verify current Metered plan), paid tiers from ~\$29+/mo |
| **Reliability & Geo Coverage** | Single region unless multiple VPS nodes are deployed | **Multi-region Anycast edge** across India/US/EU with built-in UDP `:3478`, TCP `:80/:443`, TURNS `:5349` |
| **Render Compatibility** | Works well over public VPS IP; **cannot** run Coturn UDP inside Render Web Services directly | **100% Render compatible** (`https://*.metered.ca` already allowlisted in `render.yaml` & `index.html`) |
| **Credential Security** | Excellent (HMAC-SHA1 short-lived credentials minted locally with `TURN_SHARED_SECRET`) | Excellent (server-side API key exchange returns short-lived ephemeral credentials cached in Redis) |

**Recommendation:** Use **Option B (Metered Managed TURN)** first for rapid staging and multi-region UDP/TCP/TLS relay validation across Indian & mobile carrier networks (`render.yaml` CSP already permits `https://*.metered.ca`). Migrate to **Option A (Coturn VPS with `TURN_SHARED_SECRET`)** later if monthly relay traffic outgrows managed free/starter bandwidth.

---

## 4. LiveKit Group Calling Audit

- **Backend Status (`backend/routes/calls.js:166-263`):** `POST /api/calls/sfu-token` validates `ChatGroup` membership (`403` for non-members), inspects `group.isGroupAdmin()`, signs a 2-hour `HS256` LiveKit AccessToken (`roomJoin`, `canPublish`, `canSubscribe`, `roomAdmin`), records a `CallRecord`, emits `group:call:started`, and **fails closed with HTTP `503`** when `LIVEKIT_URL`, `LIVEKIT_API_KEY`, or `LIVEKIT_API_SECRET` are unset. `LIVEKIT_API_SECRET` never leaves the backend.
- **Frontend Status:** `livekit-client` is **not installed** in `frontend/package.json`. `CallContext.js` only requests `sfu-token` and manages metadata (`groupCallSession`); real multi-participant SFU tile rendering (`LocalVideo`, `RemoteParticipants`, mic/cam toggles, screen share, active speaker) is pending LiveKit credential readiness and `livekit-client` integration.
- **Local `.env` & CSP Status:** `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` are unset locally. `render.yaml` and `frontend/public/index.html` already allowlist `https://*.livekit.cloud` and `wss://*.livekit.cloud`.
- **Cloud vs. Self-Hosted Evaluation:** **LiveKit Cloud** is recommended initially (zero VPS/TLS/UDP firewall ops, free monthly quota tier, matches `*.livekit.cloud` CSP) before considering self-hosted Docker LiveKit on a 2+ vCPU VPS (`443`/`7881`/UDP `50000-60000`).

---

## 5. Android Capacitor Audit

- `mobile-wrapper/capacitor.config.json`: `appId: "com.alumnex.connect"`, loads `https://alumnex-connect.onrender.com`.
- `mobile-wrapper/android/app/src/main/AndroidManifest.xml`: Declares `INTERNET`, `REQUEST_INSTALL_PACKAGES`, `POST_NOTIFICATIONS`, `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `ACCESS_NETWORK_STATE`, `BLUETOOTH_CONNECT`, `WAKE_LOCK`.
- **Status Classification:**
  - Open/foreground WebView calls + WebView media permissions: **Configured in code (`BridgeWebChromeClient` grants `AUDIO_CAPTURE`/`VIDEO_CAPTURE`), pending real-device APK field verification**.
  - Killed-app / lockscreen native Android call ringing: **Not implemented** (receives high-priority FCM missed-call push notifications instead of a native `ConnectionService` / CallKeep ring UI).

---

## 6. Classification Summary & Required External User Inputs

| Component | Phase 13 Classification | Blocker / Missing Requirement |
|---|---|---|
| Local / CI Automated Verification | **Completed and verified** (`138812f`) | None |
| 3-Backend Render Services (`backup`, `2`, `9y5t`) | **Configured, running live** | Staging vs production promotion policy & shared Redis decision |
| Multi-Instance Shared Redis | **Configured per-node (Split-Brain across 3 Redises)** | User approval for Option A (`SOCKET_REDIS_URL`) vs Option B (Unified `REDIS_URL`) + target Redis URL configured on Render |
| TURN Server (1:1 NAT Relay) | **Blocked by external credentials** | User account setup on **Metered** (`METERED_DOMAIN`, `METERED_API_KEY`) or **Coturn VPS** (`TURN_URLS`, `TURN_SHARED_SECRET`) |
| LiveKit Group Call SFU | **Blocked by external credentials (Backend endpoint ready; `livekit-client` UI pending infra)** | User account setup on **LiveKit Cloud** (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) |
| Real-World 1:1 Voice/Video, Network/Relay, Android APK & Group Call Matrix | **Pending real-device testing & TURN/LiveKit setup** | Requires live staging env with TURN + Redis + two physical/browser test accounts |

### Exact Manual Steps Needed From User Before Provisioning
1. **Redis Topology Decision:** Confirm **Option A** (add shared `SOCKET_REDIS_URL` on all 3 Render backends while preserving existing 3 Redises for local caches) OR **Option B** (point all 3 Render backends' `REDIS_URL` to one shared Render Redis instance).
2. **TURN Credentials (Required for Cellular/Firewall Calls):**
   - *Recommended:* Create a free account at Metered TURN Dashboard, create a TURN app, and note `METERED_DOMAIN` + `METERED_API_KEY` (to paste directly in Render Environment Variables — never commit to Git).
3. **LiveKit Credentials (Optional/Required for Multi-Participant Group SFU Video):**
   - Create a free project at LiveKit Cloud and copy `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` into Render Environment Variables (if you want us to wire `livekit-client` multi-tile UI right away or verify against staging).
4. **Staging Environment Confirmation:** Confirm whether to configure a separate Render staging backend/service (recommended) or validate directly against an isolated branch preview before production rollout.
