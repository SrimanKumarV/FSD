# Alumnex Connect — Future Horizontal Scaling Guide (Phase 10)

> **Date:** 2026-12-29
> **Branch:** `feat/zero-budget-architecture`
> **Note:** Planning & readiness guide only — **no paid resources provisioned**. Execute upgrades only when measured Phase 9 benchmarks or real user demand justify them.

---

## 1. Upgrade Triggers

Move off the single Render Free backend when **any** of the following occur consistently:
- Free-tier spin-down latency hurts active users or interrupts WebSocket sessions.
- Sustained RSS exceeds **400 MB** (`> 78%` of `512 MB` limit).
- Phase 9 measured `p95 > 800ms` or Socket.IO error rate `> 2%` at target concurrency.
- Atlas M0 approaches connection limits (`maxPoolSize: 10`), storage (`512 MB`), or sustained IOPS throttling.
- Monthly Redis command quota approaches free-tier ceiling.

---

## 2. Target Multi-Instance Architecture

```mermaid
flowchart TB
  CF["Cloudflare DNS / WAF\n(bypass /api/* cache)"] --> LB["Render / Managed LB\n(sticky cookies if polling fallback)"]
  LB --> API1["Backend Instance 1\n(SINGLE_INSTANCE_MODE=false)"]
  LB --> API2["Backend Instance 2\n(SINGLE_INSTANCE_MODE=false)"]
  API1 <--> REDIS[("Shared Persistent RESP Redis\n(read-write, non-_ro)")]
  API2 <--> REDIS
  API1 --> ATLAS[("MongoDB Atlas Replica Set\n(M10+ with backups)")]
  API2 --> ATLAS
  WORKER["Standalone Outbox Worker\n(notificationOutboxProcessor.js)"] --> ATLAS
```

---

## 3. Component-by-Component Upgrade Checklist

### A. Render Backend Instances (2+)
- Remove `SINGLE_INSTANCE_MODE=true` (or set `SINGLE_INSTANCE_MODE=false`).
- Enable Render health check pointing to `/api/health/live` (fast liveness check, zero DB/Redis storm) and use `/api/health/ready` for deploy verification.
- Zero-downtime graceful shutdown: allow `SIGTERM` handlers to stop `notificationOutboxProcessor`, close Socket.IO cleanly, quit Redis clients (`coordinationRedis.shutdown()`), and close Mongoose before process exit.

### B. Shared Persistent Redis
- Provision **one** persistent read-write RESP Redis instance (never `_ro` credentials, never REST-only HTTP API for the adapter).
- Point **both** `REDIS_URL` and `SOCKET_REDIS_URL` on every backend instance to the exact same endpoint so `canReuseCacheClient` keeps sockets at **3 per instance** instead of 4.
- Verify on each instance via a single call:
  `GET /api/health?fresh=true` → confirm `crossInstanceCoordinated: true` and `writable: true`.

### C. Socket.IO Load Balancing & Sticky Sessions
- With `transports: ['websocket', 'polling']`, sticky sessions are required **only** during HTTP long-polling handshake upgrades. WebSocket-only clients route cleanly through `@socket.io/redis-adapter` regardless of which backend they land on.
- Complete Phase 7 recommendations **before** scaling past 500 concurrent users:
  1. Coalesce the 6 global `io.emit` presence broadcasts.
  2. Move the 3 `isGlobal: true` chat broadcasts to an opt-in `room:global`.
  3. Set `perMessageDeflate: false` and `maxHttpBufferSize: 256 * 1024`.

### D. Standalone Background Worker
- Extract `backend/services/notificationOutboxProcessor.js` into a separate worker entrypoint that calls `startOutboxLoop({ handler, batchSize: 10, intervalMs: 5000 })`.
- Disable the in-process loop on web instances so API latency and background delivery scale independently.
- Keep existing Redis distributed locks (`coordinationRedis.acquireLock`) on all cron jobs (`backend/jobs/*.js`).

### E. MongoDB Atlas Production Tier (M10+)
- Upgrade to a dedicated replica set with automated daily snapshots and point-in-time recovery (PITR).
- Tune `MONGO_MAX_POOL_SIZE` per instance so `instances × maxPoolSize` stays safely below `80%` of the cluster's connection ceiling (e.g., 2 instances × `15` + 1 worker × `5` = `35` max sockets).
- Run `collMod` on `notifications.expiresAt` (from Phase 5) if not yet converted to TTL.

### F. Disaster Recovery Targets
- **Code rollback:** Deploy previous known-good Git SHA via Render manual rollback.
- **Database recovery:** Restore Atlas snapshot to a staging cluster first, verify integrity, then promote.
- **Outbox replay:** Inspect `status: 'dead'` documents in `notificationoutboxes`; once provider outage resolves, reset `status: 'pending'`, `attempts: 0`, `nextAttemptAt: new Date()` to replay cleanly with `eventKey` idempotency intact.
