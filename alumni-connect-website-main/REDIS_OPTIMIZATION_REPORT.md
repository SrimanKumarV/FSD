# Alumnex Connect — Redis Coordination & Optimization Report (Phase 4)

> **Date:** 2026-12-29
> **Branch:** `feat/zero-budget-architecture`
> **Scope:** Read-only architecture audit + configuration guidance for `backend/utils/cache.js` and `backend/utils/coordinationRedis.js`
> **Safety:** Zero production Redis resets, zero credential reads, zero live cluster mutations.

---

## 1. Current Redis Topology & Socket Count Audit

Alumnex Connect separates general caching from distributed Socket.IO/presence coordination across two modules using `redis: ^6.4.0`:

| Module | Env Variable | Role | TCP Sockets Opened |
|---|---|---|---|
| `backend/utils/cache.js` | `REDIS_URL` | Response/query caching (`get`, `set`, `del`), `setNX`, fallback `acquireLock`/`releaseLock`, health diagnostics | **1** (`redisClient`) |
| `backend/utils/coordinationRedis.js` | `SOCKET_REDIS_URL` | Shared presence hash (`active_users_instances`), distributed cron locks (atomic Lua `RELEASE_LOCK_LUA`), notification dedup `setNX`, Socket.IO `@socket.io/redis-adapter` | **2** if `SOCKET_REDIS_URL === REDIS_URL` (`pubClient` + `subClient`; reuses `cache.client` via `canReuseCacheClient` at lines `122-146`), or **3** if URLs differ (`coordClient` + `pubClient` + `subClient`) |

**Per-backend & 3-node socket totals:**

| Deployment Mode | Distinct `REDIS_URL` & `SOCKET_REDIS_URL` | Same URL (`canReuseCacheClient`) | Single-Instance (`SINGLE_INSTANCE_MODE=true`) |
|---|---:|---:|---:|
| 1 Render backend (canonical) | **4** sockets | **3** sockets | **1** socket (cache only; in-memory Socket.IO adapter) |
| 3 Render backends (current fleet) | **12** sockets | **9** sockets | N/A |

### Key Verified Findings

1. **Client reuse already exists** in `backend/utils/coordinationRedis.js:122-146`:
   When `SOCKET_REDIS_URL` and `REDIS_URL` normalize to the exact same URL, `coordClient` reuses `fallbackCache.client` instead of opening an extra TCP connection.
2. **Duplicate Redis deployments are unnecessary** under a zero-budget single-backend deployment:
   Consolidating `REDIS_URL` and `SOCKET_REDIS_URL` onto a single RESP-compatible endpoint eliminates extra free-tier Redis databases and cuts connection count by 25% per backend.
3. **Read-only (`_ro`) ACL detection is built in** (`normalizeRedisUrl` at `coordinationRedis.js:37`):
   Flags usernames ending in `_ro` immediately with `NOPERM`, preventing silent pub/sub and lock failures.
4. **Live diagnostic note** (from Phase 1 audit):
   `/admin` previously reported `Socket.IO` & `Coord Redis` as **Critical (`Adapter Sync: Not verified`)**. Always check `/api/health?fresh=true` after updating env configuration, never in tight polling loops (default `/api/health` caches diagnostics briefly to prevent Redis ping storms).

---

## 2. Data Placement Policy: Redis vs MongoDB

Ephemeral Redis **must never** hold durable application state.

| Data Category | Canonical Store | Why |
|---|---|---|
| Chat messages, call records, notifications | **MongoDB Atlas** | Durable history; survives Redis eviction/restart |
| Notification outbox / retry queue (Phase 6) | **MongoDB Atlas** | Must survive Render Free spin-down and OOM restarts |
| Project issues, sprints, comments, activity | **MongoDB Atlas** | Authoritative system of record |
| Online presence & active socket sessions | **Redis** (`active_users_instances` hash + TTL) | High-churn ephemeral state; self-expires on crash |
| Distributed cron locks (`jobs/*.js`) | **Redis** (`SET NX EX` + Lua release) | Short-lived mutual exclusion; safe if lock expires |
| Notification dedup claims | **Redis** (`setNX` with TTL, fail-open local claim) | Best-effort duplicate suppression with graceful degradation |
| Hot read-through API cache | **Redis** (`cache.js`) | Rebuildable from MongoDB on cache miss |

---

## 3. TTL Policy Matrix

| Key / Namespace | Default TTL | Source Reference | Notes |
|---|---:|---|---|
| General cache entries (`cache.set`) | `1800s` (30 min) | `cache.js:70,242` | Override explicitly per hot endpoint; avoid unbounded keys |
| `setNX` dedup / lock default | `60s` | `cache.js:87`, `coordinationRedis.js:921` | Short enough to recover quickly if a worker crashes |
| Presence sessions (`PRESENCE_TTL_SECONDS`) | `180s` (clamped `15–3600s`) | `coordinationRedis.js:61` | Refreshed by heartbeat; stale entries expire automatically |
| Write capability probe (`coord:probe:<id>`) | `20s` | `coordinationRedis.js:239` | Ephemeral health verification key |

**Rules enforced:**
- Never call `KEYS *` or `flushAll()` in production request paths.
- Keep Redis payloads small (IDs, timestamps, compact JSON status — never full user/message documents).
- All keys created for caching, locking, or presence **must** carry an explicit TTL.

---

## 4. RESP Pub/Sub vs REST-Only Redis Warning

> **Important:** `@socket.io/redis-adapter` requires persistent TCP/TLS **RESP Pub/Sub** (`SUBSCRIBE` / `PUBLISH` / `PSUBSCRIBE`).
> A REST-only HTTP Redis interface (e.g., Upstash REST API) **cannot** replace `pubClient` / `subClient` without breaking cross-instance Socket.IO room routing.

When choosing a single free-tier coordination endpoint:
- **Valid:** Redis Cloud free tier (30 MB, persistent `redis://` or `rediss://` RESP endpoint) or Upstash **TLS RESP** endpoint (`rediss://...`, subject to free monthly command quota — watch heartbeat/pub-sub command usage).
- **Invalid for adapter:** HTTP REST-only URLs (`https://...`). `normalizeRedisUrl` explicitly rejects non-`redis:` / `rediss:` protocols.

---

## 5. Reconnection & Graceful Degradation Verification

Both modules implement bounded exponential-ish backoff and safe fallback behavior:

- **Reconnect strategy** (`cache.js:165-169`, `coordinationRedis.js:136-140`):
  `Math.min(5000, Math.max(250, retries * 400))` — capped at 5 seconds to prevent reconnect storms against sleeping/recovering Redis.
- **Unavailability fallback:**
  - `cache.js` returns `undefined` on read errors and `false` on write errors so callers transparently fall back to MongoDB.
  - `coordinationRedis.js` falls back to `localPresenceFallback` / `localSetNX` (fail-open for notifications so alerts are not silently dropped during brief outages) and automatically flushes local sessions back to Redis on `ready` (`flushLocalSessionsToRedis(true)` at line `158`).
- **Single-instance zero-waste mode:**
  When running a single canonical Render Free backend (`SINGLE_INSTANCE_MODE=true`), leaving `SOCKET_REDIS_URL` unset keeps Socket.IO on its in-memory adapter (**0 pub/sub Redis sockets**, **0 pub/sub command overhead**), while `REDIS_URL` handles caching and cron locks via **1 socket** (or memory fallback if omitted).

---

## 6. Recommended Zero-Budget Configuration Path

1. **Today (1 canonical Render Free backend):**
   - Set `SINGLE_INSTANCE_MODE=true`.
   - Use **one** read-write `REDIS_URL` for hot query caching and locks (1 TCP socket total).
   - Leave `SOCKET_REDIS_URL` unset while strictly single-instance to save 2 persistent Pub/Sub sockets and free-tier command quota — **or**, if testing multi-node coordination, set `SOCKET_REDIS_URL` to the **exact same** `REDIS_URL` so `canReuseCacheClient` keeps the socket count at 3 instead of 4.
2. **Future horizontal scaling (2+ Render instances):**
   - Point both `REDIS_URL` and `SOCKET_REDIS_URL` on every instance to the **same** persistent read-write RESP Redis endpoint (with non-`_ro` credentials).
   - Verify `crossInstanceCoordinated: true` and `writable: true` via `/api/health?fresh=true`.
