# Alumnex Connect — Production Calling & Presence Diagnostics Specification

**Admin Endpoint:** `GET /api/admin/communication-diagnostics` (`[protect, admin]` RBAC enforced)  
**Health Endpoint:** `GET /api/health` (public sanitized dependency summary)  
**Admin UI:** `frontend/src/components/admin/SystemHealthAdminTab.js`

---

## 1. Security & Redaction Guarantees

- Diagnostic endpoints never expose Redis URLs, Passwords, Upstash tokens, `JWT_SECRET`, `TWILIO_API_SECRET`, `LIVEKIT_API_SECRET`, or temporary ICE credentials.
- Non-admin tokens and unauthenticated callers receive `403` / `401` from `/api/admin/communication-diagnostics`.

---

## 2. Backend Health & Diagnostic Payloads

### Public `GET /api/health`
Reports `dependencies.coordinationRedis` and `dependencies.presence`:
- `status`: `'healthy' | 'degraded' | 'failing' | 'single-node-only' | 'memory-fallback'`
- `writable`: boolean (`false` if `NOPERM`, `_ro` username, or failed `SET`/`DEL` probe)
- `permissionDenied`: boolean
- `crossInstanceCoordinated`: boolean (true only when Redis `PING`, adapter attachment, and write probe all succeed)
- Top-level HTTP/JSON `status` degrades automatically from `'ok'` to `'degraded'` when `SOCKET_REDIS_URL` is configured but non-writable (`NOPERM`) or disconnected.

### Admin-Only `GET /api/admin/communication-diagnostics`
Returns:
- `coordinationRedis`: Full `coordinationRedis.getDiagnostics()` output (`mode`, `instanceId`, `writable`, `permissionDenied`, `latencyMs`, `lastError`, `adapter`).
- `presence`: `{ activeUsersCount, statuses }` (`online`, `away`, `in_call`).
- `webrtc`: `callsModule.getWebRtcReadiness()` (`turn`, `livekit`, `telemetry` — setup latency samples & failure counts).
- `callFlowTelemetry`: `io._getCommunicationStats()` (`callAttempts`, `callDelivered`, `callFailuresByCode`, `recentCallEvents`, `connectedLocalSockets`).

---

## 3. Client & Server Log Markers

- **Server Call Telemetry (`[CallFlow]`):** Logs `instance`, `socket`, `user`, `callId`, `stage`, `code`, `method`, and `durationMs` for every failed or delivered call attempt.
- **Client Diagnostics:**
  - `SocketContext` exposes `socketDiagnostics` (`status`, `backendUrl`, `transport`, `lastConnectedAt`, `lastError`, `reconnectAttempts`, `presenceCount`).
  - `CallContext` exposes `callDiagnostics` (`lastCallId`, `lastErrorCode`, `lastErrorMessage`, `lastInitiatedAt`, `lastEndedAt`, `ackTimeoutCount`).
  - Both are surfaced in the admin-only **Real-Time Communication, Calling & Presence Diagnostics** panel inside `SystemHealthAdminTab.js`.
