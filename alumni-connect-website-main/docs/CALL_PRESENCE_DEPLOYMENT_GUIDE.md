# Alumnex Connect — Calling & Presence Production Deployment Guide

> **Safety Notice:** Do not modify production Redis (`REDIS_URL`), drop MongoDB indexes, or deploy without reviewing the configuration parity items below first.

---

## 1. Required Render Infrastructure Actions Before Production Release

Live read-only checks on `master` (`5e2c2b7`) detected two external configuration defects across the three Render backend services:

1. **Replace Read-Only `SOCKET_REDIS_URL` Credential on `alumnex-backend-backup` and `alumnex-backend-2`**
   - **Observed Error:** `NOPERM this user has no permissions to run the 'hset' command or its subcommand`.
   - **Action:** Set `SOCKET_REDIS_URL` on **all three** Render backend services (`alumnex-backend-9y5t`, `alumnex-backend-2`, `alumnex-backend-backup`) to the exact same **read-write** `rediss://default:<RW_PASSWORD>@...` Upstash/Redis connection string without surrounding quotes or `REDIS_URL=` prefixes.
2. **Synchronize Env Parity on `alumnex-backend-9y5t`**
   - Live `/api/health` on `alumnex-backend-9y5t` reported `livekitSfu.configured: false` and `coordinationRedis` timeout while `-2` and `-backup` had `livekitSfu.configured: true`.
   - **Action:** Verify `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `SOCKET_REDIS_URL`, and `JWT_SECRET` match across all three Render backend services.

---

## 2. Verification Immediately After Merging to Production

Check `/api/health` on each backend individually:
- `https://alumnex-backend-9y5t.onrender.com/api/health`
- `https://alumnex-backend-2.onrender.com/api/health`
- `https://alumnex-backend-backup.onrender.com/api/health`

Confirm on **every** instance:
- `status`: `"ok"`
- `dependencies.coordinationRedis.status`: `"healthy"`
- `dependencies.coordinationRedis.writable`: `true`
- `dependencies.coordinationRedis.permissionDenied`: `false`
- `dependencies.coordinationRedis.crossInstanceCoordinated`: `true`
- `dependencies.turnRelay.configured`: `true` (`provider: "twilio"`)
- `dependencies.livekitSfu.configured`: `true`

Then log in as Admin and open **Admin Portal -> System Health -> Real-Time Communication, Calling & Presence Diagnostics** to verify live `callAttempts`, `activeUsersCount`, and `writable: true`.
