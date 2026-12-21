# Alumnex Connect — Production Calling & Online Presence Root Cause Audit

**Audited Baseline:** `master` commit `5e2c2b7`  
**Investigation Branch:** `feature/fix-production-calling-and-presence`  
**Live Endpoints Verified Read-Only (`/api/health` at `2026-12-21T18:44Z`):**
- `https://alumnex-backend-backup.onrender.com/api/health`
- `https://alumnex-backend-2.onrender.com/api/health`
- `https://alumnex-backend-9y5t.onrender.com/api/health`

---

## 1. Executive Summary of Actual Production Root Causes

Live inspection of `/api/health` across all three Render backends combined with end-to-end source tracing uncovered **exact interlocking causes** for both failures:

### Failure 1: Starting a 1:1 Call Displays `"Failed to initiate call"`
1. **Production Shared Redis Credential Uses Read-Only Permissions (`NOPERM`):**
   Live `/api/health` telemetry from both `alumnex-backend-backup` and `alumnex-backend-2` explicitly showed:
   - `dependencies.coordinationRedis.lastError`: `"NOPERM this user has no permissions to run the 'hset' command or its subcommand"` (`errors: 11` on `backup`, `errors: 10` on `-2`).
2. **`socketHandler.js` Unconditionally Calls Cross-Node `io.in(receiverId).fetchSockets()` Inside `call:request`:**
   - In `@socket.io/redis-adapter`, `fetchSockets()` executes `pubClient.publish(...)` to solicit socket lists from peer backends within `requestsTimeout` (`5000ms`).
   - With a read-only (`NOPERM`) Upstash credential, `PUBLISH` throws `ReplyError: NOPERM` synchronously/asynchronously. Even with a healthy credential, if any one of the three Render instances is sleeping, cold-starting, or transiently unreachable, `fetchSockets()` throws `Error: timeout reached while waiting for fetchSockets response` after `5000ms`.
   - `backend/socket/socketHandler.js` line 759 caught **all** exceptions (`fetchSockets` NOPERM, `fetchSockets` timeout, MongoDB `CastError` on malformed `receiverId`, `CallRecord.create` duplicate errors) into a single opaque catch block returning `'Failed to initiate call'`.
3. **Render Configuration Drift Across Instances:**
   - Live `/api/health` on `alumnex-backend-9y5t` showed `livekitSfu.configured: false` and `coordinationRedis.lastError: "Connection timeout"`, whereas `alumnex-backend-backup` and `alumnex-backend-2` showed `livekitSfu.configured: true` with `NOPERM` errors—confirming environment configuration differed across the three Render services.
4. **False-Green Diagnostics Masked the Broken System:**
   - `coordinationRedis.getDiagnostics()` only executed `coordClient.ping()` (which read-only Redis users are permitted to run) and ignored prior `NOPERM` write errors and untested `PUBLISH` capability, falsely returning `status: "healthy"`, `crossInstanceCoordinated: true`, and top-level `/api/health` `status: "ok"`.
5. **Frontend `CallContext.js` Lacked ACK Timeouts & Immediate Cleanup on Rejection:**
   - `socket.emit('call:request', ..., ack)` neither enforced a bounded ACK timeout nor stopped local media tracks/ringtone inside the `ack` failure path if `call:error` was dropped during reconnects.

### Failure 2: Users' Online / Active Status Missing or Unreliable
1. **Shared Redis `NOPERM` Prevented All Presence Writes (`activeUsersCount: 0`):**
   - `coordinationRedis.setActiveUser()` failed on `HSET` due to `NOPERM`, yet `getActiveUsers()` still queried `HGETALL` on Redis (which succeeded on read-only tokens and returned empty `{}`), erasing even locally connected users from the online snapshot.
2. **No Per-Socket / Multi-Device Session Tracking:**
   - Presence keys (`${uid}::${instanceId}`) did not isolate individual browser tabs or multiple devices connected to the same backend instance, risking disconnect races between tabs/devices.
3. **`user:away` / `user:back` / `in_call` Transitions Were Never Broadcast:**
   - `socketHandler.js` received `user:away` and `user:back` from clients without broadcasting `user:presence` / `user:away` / `user:back` events via `io.emit`, and `SocketContext.js` had no listeners or state structure for `away`, `in_call`, or `lastSeen`.
4. **Initial Snapshot Timing Race on Socket Connect:**
   - `SocketContext.js` emitted `get:users:online` immediately on `'connect'` before the server finished recording the new user's session in Redis.
5. **Token Refresh Desynchronization & Frontend ID Normalization Gaps:**
   - `frontend/src/utils/api.js` refreshed JWTs silently in `mobileTokenStore` without notifying `AuthContext` / `SocketContext`, causing stale Socket.IO auth tokens on subsequent reconnects, and `connect_error` triggered server failover even on JWT auth errors.
   - `UserProfile.js` and `GroupAdminDrawerModal` (`ChatModals.js`) lacked live online/away/in-call/last-seen badges, and `DefaultNetwork.js` / `StitchNetwork.js` checked `onlineUsersMap.has(user._id)` without normalizing IDs cleanly.
