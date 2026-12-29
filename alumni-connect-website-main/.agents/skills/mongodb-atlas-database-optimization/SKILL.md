---
name: mongodb-atlas-database-optimization
description: >-
  MongoDB Atlas and Mongoose 9 optimization guide for Alumnex Connect's 37
  schemas, config/db.js resilient connector, dbReady 503 fast-fail middleware,
  indexing, pagination, projections, and safe schema changes. Use when
  designing schemas, writing queries, or debugging slow/failing endpoints.
---

# MongoDB Atlas & Database Optimization

Keep MongoDB Atlas CPU, IOPS, and connection counts minimal across the three-instance Render backend cluster.

## Verified Setup

- Both `backend/` and root use **`mongoose: ^9.13.4`**.
- Connection lifecycle lives in `backend/config/db.js` (resilient connection handling).
- Fast-fail readiness guard lives in `backend/middleware/dbReady.js` — returns HTTP `503` (`code: 'DB_UNAVAILABLE'`, `Retry-After: 5`) instead of letting Mongoose buffer operations for 10s when disconnected.
- **37 models** live under `backend/models/` (including `CallRecord`, `ConversationPreference`, `MfaChallenge`, `MfaRecoveryRequest`, `SecurityEvent`, `TrustedDevice`, `UserSession` added in recent commits).
- Tests use `mongodb-memory-server` (`backend/tests/setup.js`).

## Optimization Rules

1. **Use `dbReady.js` fast-fail guards** on DB-dependent endpoints instead of relying on Mongoose buffering timeouts.
2. **No unbounded queries**: Always apply `.limit()` and deterministic pagination with capped page sizes.
3. **Use projections & `.lean()`**: Exclude `password`/MFA secrets and large arrays; use `.lean()` for read-only endpoints.
4. **Avoid N+1 queries**: Batch with `$in`, aggregation `$lookup`, or field-selected `.populate()`.
5. **Index for real query patterns** (ESR rule: Equality, Sort, Range); keep partial unique indexes intact (verified for Phase 13).
6. **Reuse the singleton connection** managed by `config/db.js`; never call `mongoose.connect()` per request.
7. **Production safety**: Never connect to production MongoDB Atlas automatically or run destructive migrations without explicit authorization.
