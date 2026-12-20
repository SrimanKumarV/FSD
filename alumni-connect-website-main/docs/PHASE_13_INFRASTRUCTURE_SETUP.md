# Phase 13 — Infrastructure Provisioning & Setup Guide (Option A)

**Branch:** `feature/complete-communication-system`  
**Architecture Approved:** **Option A — Separate Shared `SOCKET_REDIS_URL` Coordination Architecture**  
**Targets:** Render Backends (`alumnex-backend-backup`, `alumnex-backend-2`, `alumnex-backend-9y5t`), Metered Managed TURN, LiveKit Cloud SFU.

---

## 1. Decision 1 — Shared Coordination Redis (`SOCKET_REDIS_URL`) Setup

### Architectural Behavior Implemented
- Each backend preserves its own existing `REDIS_URL` untouched for ordinary HTTP caches (`external_contests`, `events`, `activity:dashboard:*`, `jobs:*`, `turn:metered:ephemeral`).
- A new independent coordination layer (`backend/utils/coordinationRedis.js`) reads `process.env.SOCKET_REDIS_URL` and powers:
  1. `@socket.io/redis-adapter` pub/sub (`backend/server.js`)
  2. Real-time presence (`active_users` hash in `backend/socket/socketHandler.js`)
  3. Distributed cron locks & idempotency claims (`backend/jobs/activityReminderCron.js`, `engagementCron.js`, `calendarWatchRenewalCron.js`)
  4. Distributed notification deduplication (`notif:dedup:*` in `backend/services/notificationDispatcher.js`)
- **Safe Outage & Missing-Var Fallback:** If `SOCKET_REDIS_URL` is unset, `coordinationRedis` reports `crossInstanceCoordinated: false` (`single-node-only` or `memory-fallback`) and logs a clear startup warning without falsely claiming cross-instance sync works. If `SOCKET_REDIS_URL` drops temporarily at runtime, reconnect backoff engages cleanly (up to 5s interval) without crashing Express.

### Exact Manual Render Configuration Steps (Zero Deletion of Existing Redises)
1. Provision **one** shared Redis instance for coordination (either a new Render Key Value / Upstash Redis instance, OR designate **one existing** Redis external URL you wish to share strictly for `SOCKET_REDIS_URL` — keeping all three `REDIS_URL` values intact).
2. In **Render Dashboard**, open each of the 3 backend services:
   - `alumnex-backend-backup`
   - `alumnex-backend-2`
   - `alumnex-backend-9y5t`
3. Under **Environment -> Add Environment Variable**, add **the exact same value** on all 3 services:
   ```env
   SOCKET_REDIS_URL=<your-shared-coordination-redis-connection-url>
   ```
   *(Use `rediss://...` TLS URL if connecting to an external managed Redis / Upstash; keep existing `REDIS_URL` untouched on all 3 services.)*
4. Trigger deploy / restart on all 3 backend services (starting with staging if testing first).
5. Verify via `GET https://<backend>/api/health` on all 3 nodes:
   - `dependencies.coordinationRedis.sharedConfigured === true`
   - `dependencies.coordinationRedis.crossInstanceCoordinated === true`
   - `dependencies.coordinationRedis.connected === true`
   - `dependencies.coordinationRedis.status === "healthy"`
   - `dependencies.socketioAdapter.mode === "redis-adapter"`

> **Rollback:** Remove `SOCKET_REDIS_URL` from Render env vars on any/all nodes to revert cleanly to the prior local `REDIS_URL` behavior with zero database/Redis data loss.

---

## 2. Decision 2 — Metered Managed TURN Relay Setup

### How Backend Integration Works (`backend/routes/calls.js`)
- `GET /api/calls/ice-config` requires authenticated JWT (`protect`) and responds with `Cache-Control: no-store`.
- When `METERED_DOMAIN` and `METERED_API_KEY` are configured:
  - Server calls `https://<METERED_DOMAIN>/api/v1/turn/credentials?apiKey=<METERED_API_KEY>` (never sent to browsers).
  - Caches returned STUN/TURN (`turn:` UDP/TCP and `turns:` TLS) entries in local `cache` (`30 min` TTL) and returns `turnConfigured: true`, `turnProvider: "metered-ephemeral-api"`, `ttlSeconds: 3600`.
  - If Metered fails or variables are unset, safely degrades to Google/Cloudflare STUN (`turnConfigured: false`, `turnProvider: "stun-only"`).

### Exact Manual Metered Account & Render Steps
1. Sign up / log in at **Metered.ca** -> **Metered TURN** dashboard.
2. Create a TURN project/application (free starter quota is available; check current monthly GB limits).
3. Copy your app's **TURN Domain** (e.g., `your-app.metered.live`) and **API Secret Key**.
4. In Render Dashboard -> Environment Variables on **all 3 backend services**, add:
   ```env
   METERED_DOMAIN=your-app.metered.live
   METERED_API_KEY=<your-metered-secret-api-key>
   ```
5. Verify `GET /api/health` (`dependencies.webrtcTurn.configured === true`, `provider === "metered-ephemeral-api"`), then test 1:1 calling with `sessionStorage.setItem('alumnex_force_turn_relay', '1')` or `?forceRelay=1` on the web client and confirm `RELAY` appears in the `VideoCallOverlay` network HUD.

---

## 3. Decision 3 — LiveKit Cloud SFU Group Calling Setup

### How Backend & Frontend Work
- Backend (`POST /api/calls/sfu-token`) verifies JWT auth + `ChatGroup.isGroupMember()`, computes `roomAdmin` from `isGroupAdmin()`, signs a 2-hour `HS256` LiveKit AccessToken JWT using `LIVEKIT_API_SECRET` (server-side only), records `CallRecord`, and broadcasts `group:call:started`.
- Frontend (`LiveKitGroupCallModal.js` using `livekit-client`) remains disabled (`503`) until LiveKit credentials are configured on Render. Once configured, it renders real multi-participant video/audio tiles, active speaker rings, mic/cam/screen-share controls, participant drawer, and reconnection states.

### Exact Manual LiveKit Cloud & Render Steps
1. Sign up / log in at **LiveKit Cloud** (`cloud.livekit.io`) and create a project.
2. Copy the **WebSocket URL** (`wss://<project>.livekit.cloud`), **API Key**, and **API Secret** from **Settings -> Keys**.
3. In Render Dashboard -> Environment Variables on **all 3 backend services**, add:
   ```env
   LIVEKIT_URL=wss://<your-project>.livekit.cloud
   LIVEKIT_API_KEY=<your-livekit-api-key>
   LIVEKIT_API_SECRET=<your-livekit-api-secret>
   ```
4. Verify CSP in `render.yaml` and `frontend/public/index.html` already includes `https://*.livekit.cloud` and `wss://*.livekit.cloud` (`connect-src`).
5. Confirm `GET /api/health` shows `dependencies.livekitSfu.configured === true` and `status === "healthy"`.
