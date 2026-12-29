# Alumnex Connect — Socket.IO & Real-Time Scaling Report (Phase 7)

> **Date:** 2026-12-29
> **Branch:** `feat/zero-budget-architecture`
> **Stack:** `socket.io: ^4.8.4`, `socket.io-client: ^4.8.4`, `@socket.io/redis-adapter`
> **Scope:** Read-only audit of `backend/server.js`, `backend/socket/socketHandler.js`, and `frontend/src/contexts/SocketContext.js`

---

## 1. Verified Configuration Snapshot

### Server (`backend/server.js:53-65`)
- Uses `socketIo(server, { cors: { origin: allowedOrigins, methods: ["GET", "POST"], credentials: true } })`.
- Attaches `@socket.io/redis-adapter` via `coordinationRedis.initSocketAdapter(io, createAdapter)` when `NODE_ENV !== 'test'`.
- **Uses Socket.IO defaults** for heartbeat and buffering (none explicitly overridden):
  - `pingInterval`: `25000ms` (25s)
  - `pingTimeout`: `20000ms` (20s)
  - `maxHttpBufferSize`: `1 MB`
  - `perMessageDeflate`: enabled by default for polling/WS upgrades (consumes extra CPU/RAM per socket on `512 MB` Render Free)

### Client (`frontend/src/contexts/SocketContext.js:108-115`)
- `transports: ['websocket', 'polling']` (prefers WebSocket directly, falls back gracefully to polling)
- `reconnection: true`, `reconnectionAttempts: Infinity`, `reconnectionDelay: 1000`, `reconnectionDelayMax: 10000` (exponential backoff capped at 10s — already well-behaved)
- **Phase 3 optimization already applied (`1c6cf62`):** removed the duplicate `400ms` `get:users:online` emit (`secondarySyncTimer`) on every connect, cutting connect-time presence requests by **50%**.

---

## 2. Global Broadcast (`io.emit`) Audit

A full scan of `backend/socket/socketHandler.js` found **10** global `io.emit(...)` calls (0 `socket.broadcast.emit`):

| Line | Event | Scope | Scaling Assessment |
|---:|---|---|---|
| `213` | `user:presence` | Global | **High fan-out** ($O(N^2)$ during reconnect waves) |
| `340` | `user:presence` | Global | **High fan-out** ($O(N^2)$ during reconnect waves) |
| `397` | `user:online` | Global | **High fan-out** ($O(N^2)$ during Render wake-up) |
| `450` | `user:away` | Global | **High fan-out** |
| `457` | `user:back` | Global | **High fan-out** |
| `1493` | `user:offline` | Global | **High fan-out** |
| `555` | `message:received` | Global chat only (`isGlobal: true`) | Safe functionally; DMs/groups already use `io.to(uid)` |
| `772` | `message:reacted` | Global chat only (`isGlobal: true`) | Safe functionally; DMs/groups already use `io.to(uid)` |
| `815` | `message:unsent` | Global chat only (`isGlobal: true`) | Safe functionally; DMs/groups already use `io.to(uid)` |
| `1516` | `system:message` | Admin broadcast | Rare; acceptable |

### Primary Bottleneck for 500–1,000 Concurrent Users
When 1,000 users reconnect after a Render Free wake-up or network flap, **6** global presence events trigger up to `1,000 × 1,000 = 1,000,000` outbound event deliveries. By contrast, private DMs, group messages, reactions, unsends, and call signaling already use targeted `io.to(userId)` rooms.

---

## 3. Recommended Incremental Optimizations (Pre-Load-Test)

1. **Coalesce presence broadcasts** (highest ROI):
   Throttle/batch `user:presence` / `user:online` / `user:offline` updates into a 1–2s coalesced snapshot or scope delivery to active conversation/connection rooms (`presence:watchers:<uid>`) rather than broadcasting every tab switch to all connected sockets.
2. **Opt-in global chat room (`room:global`):**
   Join clients to `room:global` only while the Global Chat view is mounted, converting lines `555`, `772`, and `815` from `io.emit` to `io.to('room:global').emit`.
3. **Tune heartbeat & memory on Render Free (`512 MB`):**
   Consider raising `pingInterval: 30000`, `pingTimeout: 25000`, disabling `perMessageDeflate: false` (saves per-socket zlib buffer RAM), and capping `maxHttpBufferSize: 256 * 1024` (uploads already go through Cloudinary/Multer HTTP routes, not Socket.IO).
4. **Add jitter to client reconnect backoff:**
   Socket.IO client already supports `randomizationFactor: 0.5` (default) to spread reconnect storms; keep `reconnectionDelayMax` at `10000–30000ms` so sleeping Render instances are not hammered.

---

## 4. Real-Time Feature Checklist

| Capability | Mechanism | Status |
|---|---|---|
| Cross-user DM messaging | `io.to(uid).emit(...)` + idempotency key | Room-scoped (verified) |
| Group conversations | `getAuthorizedGroupMemberIds` + `io.to(uid)` | Room-scoped (verified) |
| Online / away / in_call / offline presence | `coordinationRedis` hash + TTL (`180s`) | Verified (`SocketPresence.test.js` 2/2) |
| Multi-device sessions | `active_users_instances` per-session tracking | Implemented in `coordinationRedis.js` |
| Reconnection & auth refresh | `auth:refresh` + bounded backoff (`1s–10s`) | Verified (`SocketPresence.test.js` 2/2) |
| Connect-time presence request | Single `get:users:online` emit | Optimized in Phase 3 (`1c6cf62`) |
| Call signaling | Targeted `call:request` / `call:signal` / `call:end` | Room-scoped; LiveKit SFU for group calls |
| Multi-instance Redis adapter | `@socket.io/redis-adapter` via `SOCKET_REDIS_URL` | Ready (requires shared read-write RESP Redis) |

---

## 5. Multi-Instance Scaling Readiness

No architectural rewrite is required to scale beyond 1 backend instance:
- All room-targeted emits already route transparently through `@socket.io/redis-adapter` when `SOCKET_REDIS_URL` points to a shared persistent RESP Redis endpoint.
- Presence TTL aggregation lives in Redis (`active_users_instances`), not process-local memory.
- **Note:** Actual concurrent capacity (`50 → 100 → 250 → 500 → 1,000` sockets) must be **measured** using the controlled Phase 9 scripts against a local/staging target — never assumed.
