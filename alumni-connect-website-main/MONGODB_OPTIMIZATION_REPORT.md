# Alumnex Connect — MongoDB Optimization Report (Phase 5)

> **Date:** 2026-12-29
> **Branch:** `feat/zero-budget-architecture`
> **Stack:** `mongoose: ^9.13.4` + MongoDB Atlas (51 model files under `backend/models/`)
> **Safety:** Zero production Atlas connections, zero destructive migrations, zero data wipes.

---

## 1. Connection Pool & Resilience Audit (`backend/config/db.js`)

Alumnex Connect's singleton connector is already tuned conservatively for Render Free (`512 MB` RAM) + MongoDB Atlas M0:

| Option | Default | Env Override | Zero-Budget Rationale |
|---|---:|---|---|
| `family` | `4` | — | Forces IPv4 to avoid slow IPv6 DNS fallbacks on Render |
| `maxPoolSize` | `10` (clamped `5–20`) | `MONGO_MAX_POOL_SIZE` | Keeps per-backend connection footprint low on Atlas M0 limits |
| `minPoolSize` | `0` (clamped `0–5`) | `MONGO_MIN_POOL_SIZE` | Releases idle sockets while the free instance sleeps/idles |
| `maxIdleTimeMS` | `60000` (min `15000`) | `MONGO_MAX_IDLE_TIME_MS` | Reclaims stale pooled sockets within 60s |
| `serverSelectionTimeoutMS` | `20000` | `MONGO_SERVER_SELECTION_TIMEOUT_MS` | Tolerates Atlas M0 cold DNS/SRV/TLS primary discovery |
| `connectTimeoutMS` | `15000` | `MONGO_CONNECT_TIMEOUT_MS` | Bounded handshake timeout |
| `socketTimeoutMS` | `25000` | `MONGO_SOCKET_TIMEOUT_MS` | Prevents hung queries from pinning pool slots |

**Fast-fail guard (`backend/middleware/dbReady.js`):**
Returns HTTP `503` (`code: 'DB_UNAVAILABLE'`, `Retry-After: 5`) immediately when `mongoose.connection.readyState !== 1`, preventing Mongoose 10-second buffering queues from exhausting Node memory during Atlas hiccups.

**Connection footprint comparison:**
- 3 Render backends × `maxPoolSize: 10` = up to **30** concurrent sockets against Atlas.
- 1 canonical Render backend × `maxPoolSize: 10` = up to **10** concurrent sockets (67% reduction in peak pool overhead).

---

## 2. TTL Index Audit Across `backend/models/`

Before Phase 5, 6 models properly declared TTL indexes while `Notification.js` indexed `{ expiresAt: 1 }` **without** `{ expireAfterSeconds: 0 }`:

| Model | Field | TTL Option | Status |
|---|---|---|---|
| `Message.js:372` | `expiresAt` | `{ expireAfterSeconds: 0 }` | OK |
| `MfaChallenge.js:58` | `expiresAt` | `{ expireAfterSeconds: 0 }` | OK |
| `MfaRecoveryRequest.js:101` | `expiresAt` | `{ expireAfterSeconds: 0 }` | OK |
| `TrustedDevice.js:51` | `expiresAt` | `{ expireAfterSeconds: 0 }` | OK |
| `UserSession.js:60` | `expiresAt` | `{ expireAfterSeconds: 0 }` | OK |
| `SecurityEvent.js:56` | `createdAt` | `{ expireAfterSeconds: 31536000 }` (365 days) | OK |
| **`Notification.js:185`** | **`expiresAt`** | **Missing -> Fixed to `{ expireAfterSeconds: 0 }`** | **Fixed in Phase 5** |

### Why This Matters
`Notification.createNotification` (`line 261`) and `createOrClaimNotification` (`line 292`) already default `expiresAt` to **30 days**. Adding `{ expireAfterSeconds: 0 }` delegates cleanup to MongoDB's background TTL monitor instead of letting expired notifications accumulate indefinitely or requiring manual `deleteExpired()` sweeps on Atlas M0 storage.

### Safe Rollout Note (Existing Atlas Collections)
If the production `notifications` collection already has a non-TTL index named `expiresAt_1`, Mongoose's automatic `createIndex` may log an `IndexOptionsConflict` warning rather than overwriting it. When ready to apply on Atlas during a maintenance window, convert it safely in place with `collMod` (zero collection lock or rebuild):

```js
db.runCommand({
  collMod: 'notifications',
  index: {
    keyPattern: { expiresAt: 1 },
    expireAfterSeconds: 0
  }
});
```

Rollback is identical with `expireAfterSeconds` removed or by re-creating the non-TTL index if ever required (note: TTL only deletes documents whose `expiresAt` date is in the past).

---

## 3. Additional Query & Schema Optimization Findings (Follow-Up Backlog)

These items were verified by read-only audit and are documented without risky speculative rewrites:

1. **Unprojected `.populate()` chains in `Notification.js`:**
   `findUnreadForUser` (`lines 310-326`) and `findAllForUser` (`lines 329-344`) execute **8** `.populate(...)` calls per query (including full unprojected documents for `mentorshipId`, `jobId`, `eventId`, `forumPostId`, `contestId`, `messageId`) without `.lean()`. Adding targeted `select` projections and `.lean()` will meaningfully reduce Atlas payload size and Node heap pressure.
2. **Deprecated Mongoose 9 `{ new: true }` option:**
   **24** non-test occurrences remain under `backend/**/*.js` (Mongoose 9 prefers `{ returnDocument: 'after' }`). Migrate incrementally when touching those files.
3. **Atlas M0 Topology Guardrails:**
   - Do **not** attempt manual replica creation, sharding, or duplicate databases on free Atlas M0.
   - Keep `partialFilterExpression` unique indexes intact (e.g., `Notification.js:173-179` on `{ recipient: 1, dedupKey: 1 }`).
   - Always paginate list endpoints with bounded `.limit()`, apply field projections, and prefer `.lean()` on read-only paths.

---

## 4. Verification Checklist

- [x] `Notification.schema.indexes()` confirms `{ expiresAt: 1 }` carries `{ expireAfterSeconds: 0 }`.
- [x] `tests/fcmNotification.test.js` and `tests/criticalLoginDbReadiness.test.js` executed via `mongodb-memory-server` (zero production Atlas access).
- [ ] Run `collMod` on production Atlas **only** with explicit user approval during a maintenance window.
