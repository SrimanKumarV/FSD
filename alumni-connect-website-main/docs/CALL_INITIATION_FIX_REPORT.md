# Alumnex Connect — 1:1 Call Initiation Fix Report

**Branch:** `feature/fix-production-calling-and-presence`  
**Baseline:** `master` (`5e2c2b7`)

---

## 1. Root Causes Fixed

1. **Unbounded `io.in(receiverId).fetchSockets()` Inside `call:request`**
   - Calling `fetchSockets()` directly caused `@socket.io/redis-adapter` to hang up to `5000ms` when any peer backend was asleep or throw `NOPERM` on read-only Upstash Redis credentials, falling into an opaque `catch` returning `'Failed to initiate call'`.
2. **Phantom `'default'` Presence Session Creation on `call:end`**
   - `socketHandler.js` called `coordRedis.updateSessionAvailability(targetId, 'default', 'online')`, which created a ghost `${targetId}::default` entry in `localSessions` and `active_users_instances`. That prevented `removeActiveSession` from ever treating the peer as fully offline on disconnect and broke dangling-call cleanup (`call:ended` with `reason: 'disconnect'`).
3. **False-Green Coordination Health Reporting**
   - `coordinationRedis.getDiagnostics()` only checked `PING` instead of testing Redis write (`SET`/`DEL`) and adapter `PUB/SUB` permissions, masking `NOPERM` errors behind `status: "healthy"`.
4. **Frontend Missing ACK Timeout & Synchronous Ref Sync**
   - `CallContext.js` lacked an ACK timeout on `call:request`, left local media/ringtone running if ACK returned `{ ok: false }` synchronously before React effects flushed `callInfoRef`, and duplicated error toasts.

---

## 2. Backend Fixes Implemented

### `backend/utils/coordinationRedis.js`
- Added `verifyWriteCapability()` (`SET`/`DEL` probe) + `recordRedisWriteError()` detecting `NOPERM` / `READONLY` errors and marking `state.writeHealthy = false` and `state.permissionDenied = true`.
- Fixed `updateSessionAvailability(userId, sessionId, availability)` so calling with `sessionId = null | 'default'` updates only existing live sessions (local and Redis) without creating phantom `'default'` entries.
- Updated `getDiagnostics()` to expose `writable`, `permissionDenied`, honest `status` (`'healthy' | 'degraded' | 'failing' | 'single-node-only' | 'memory-fallback'`), `crossInstanceCoordinated`, and nested `presence` / `adapter` diagnostics.

### `backend/socket/socketHandler.js`
- Added `safeFetchSockets(io, roomId, timeoutMs = 1500)` bounded via `Promise.race`.
- Implemented multi-stage `resolveRecipientAvailability(io, coordRedis, receiverId)` returning structured resolution metadata (`local-room`, `redis-fetch-sockets`, `shared-presence-registry`) or explicit failure codes (`CALL_SOCKET_UNAVAILABLE`, `CALL_PRESENCE_UNAVAILABLE`).
- Replaced the generic `'Failed to initiate call'` catch block with structured error codes and ACKs:
  - `CALL_INVALID_RECIPIENT`
  - `CALL_RATE_LIMITED`
  - `CALL_BLOCKED`
  - `CALL_DATABASE_ERROR`
  - `CALL_RECIPIENT_BUSY`
  - `CALL_RECIPIENT_OFFLINE`
  - `CALL_PRESENCE_UNAVAILABLE`
  - `CALL_SOCKET_UNAVAILABLE`
  - `CALL_SESSION_CREATION_FAILED`
- Added idempotent duplicate `callId` handling returning `{ ok: duplicateCall.status === 'ringing', callId, status, deduplicated: true }`.
- Updated `call:end` to invoke `updateSessionAvailability(targetId, null, 'online')` safely.
- Added `[CallFlow]` structured logging and runtime telemetry counters exposed via `io._getCommunicationStats()`.

### `backend/server.js` & `backend/routes/admin.js`
- `/api/health` now marks coordination `degraded` / `failing` when `coordStats.permissionDenied || !coordStats.writable` and reports `dependencies.presence`.
- Added admin-only `GET /api/admin/communication-diagnostics` returning sanitized `coordinationRedis`, `presence`, `webrtc`, and `callFlowTelemetry`.

---

## 3. Frontend Fixes Implemented

### `frontend/src/contexts/CallContext.js`
- Synchronously updates `callInfoRef.current` and `callStateRef.current` inside `startCall` and `resetCall` so fast/synchronous ACKs never drop.
- Enforces a `10000ms` ACK timeout (`CALL_ACK_TIMEOUT`) on `call:request` that emits `call:end` (`reason: 'network_error'`), stops ringtone & local media tracks, and resets `callState`.
- Deduplicates ACK + `call:error` handling per `callId` via `lastHandledErrorCallIdRef`, stops media/ringtone immediately on rejection/busy/offline, and exposes `callDiagnostics` plus `useOptionalCall()`.

### `frontend/src/utils/api.js` & `frontend/src/contexts/AuthContext.js`
- `api.js` dispatches `window` event `auth:token-refreshed` upon silent `/auth/refresh`; `AuthContext.js` listens and updates React `token`/`user` state so `SocketContext` stays synchronized.
