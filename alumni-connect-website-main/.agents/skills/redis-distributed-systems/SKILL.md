---
name: redis-distributed-systems
description: >-
  Redis Cloud and distributed-state guidelines for Alumnex Connect's three-node
  Render backend cluster covering cache.js, coordinationRedis.js
  (SOCKET_REDIS_URL), Socket.IO Redis adapter, TTLs, atomic Lua locks, and
  health probe caching. Use when modifying caching, locks, or pub/sub.
---

# Redis & Distributed Systems

Alumnex Connect runs **three Render backend instances** (`alumnex-backend-backup`, `alumnex-backend-2`, `alumnex-backend-9y5t`) with separate Redis concerns for caching vs. shared socket/presence coordination.

## Verified Redis Implementation

- **Cache Client** (`backend/utils/cache.js`, `redis: ^6.4.0`): Uses real Redis when `NODE_ENV === 'production'` or `REDIS_URL` is set, falling back to in-memory `mockCache` in dev/test. Provides `get`, `set` (default TTL `1800`s), `del`, `flushAll`, `setNX`, `acquireLock` (`SET NX EX`), and `releaseLock` (atomic Lua script).
- **Shared Coordination Redis** (`backend/utils/coordinationRedis.js`): Driven by **`SOCKET_REDIS_URL`** for cross-instance Socket.IO adapter scaling, presence TTL isolation, and diagnostics (`getDiagnostics()`). Sanitizes wrapped Redis env URLs to prevent boot crashes on malformed values.
- **Health Probe Caching** (`backend/server.js`): `/api/health` caches Redis/coordination diagnostics briefly (bypassable with `?fresh=true`) to prevent Redis ping storms.

## Engineering Rules

1. **Multi-instance safety**: Never replace `acquireLock`/`releaseLock` or `coordinationRedis` state with process-local `Map`/`Set` for cron deduplication (`jobs/*.js`), presence, or cross-instance call routing.
2. **Always set explicit TTLs** on cache entries, presence keys, locks, and ephemeral records.
3. **Graceful degradation & NOPERM hygiene**: Handle Redis errors/ACL restrictions (`NOPERM`) cleanly without crashing Express handlers; avoid `KEYS *` scans or `flushAll()` in production code paths.
4. **Reuse clients** instead of spawning new Redis connections per module.
5. **Respect health-check caching**: Never remove the short-lived cache in `/api/health` or hammer Redis on unauthenticated probes.
6. **Never connect to production Redis Cloud automatically** during local testing.
