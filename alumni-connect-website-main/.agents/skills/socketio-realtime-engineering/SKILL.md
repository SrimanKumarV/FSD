---
name: socketio-realtime-engineering
description: >-
  Socket.IO 4.8 real-time engineering guidelines for Alumnex Connect covering
  JWT/cookie socket auth, SOCKET_REDIS_URL Redis adapter scaling, chat
  messaging, multi-device presence, notifications, call signaling, and
  reconnection safety. Use when modifying socketHandler.js or SocketContext.js.
---

# Socket.IO Real-Time Engineering

Keep Socket.IO events consistent, leak-free, and cluster-safe across `frontend/src/contexts/SocketContext.js`, `frontend/src/contexts/CallContext.js`, and `backend/socket/socketHandler.js`.

## Verified Real-Time Architecture (`82e782e`)

- **Server**: `socket.io: ^4.8.4` attached to `http.createServer(app)` in `backend/server.js`, scaled via `@socket.io/redis-adapter` using shared **`coordinationRedis.js` (`SOCKET_REDIS_URL`)**.
- **Auth Middleware** (`backend/socket/socketHandler.js`): Accepts `socket.handshake.auth.token`, `Authorization: Bearer ...` header, or `token` cookie fallback. Rejects missing/invalid tokens and deactivated users (`!user.isActive`).
- **CORS**: Shares `allowedOrigins` (localhost, Capacitor origins, `FRONTEND_URL`).
- **Client**: `socket.io-client: ^4.8.4` managed in `SocketContext.js` (tests in `SocketPresence.test.js`).
- **Key Signaling & Messaging Events**: `message:send`, `call:request`, `call:incoming`, `call:answer`, `call:accepted`, `call:signal`, `call:end`, `call:ended`, `call:error`.

## Engineering Rules

1. **Symmetric event contracts**: When adding or renaming an event payload, update emitter and listener together across backend and frontend.
2. **Prevent duplicate listeners & leaks**: In React `useEffect`, register listeners with named handlers and always unregister the exact handler via `socket.off(event, handler)` in the cleanup function.
3. **Single socket connection per session**: Reuse `useSocket()` rather than calling `io(...)` inside individual pages or components.
4. **Cluster-safe broadcasts**: Use room-targeted emits (`io.to(roomId).emit(...)`) so `@socket.io/redis-adapter` routes correctly across all 3 Render instances. Do not assume sender and recipient share the same Node process.
5. **Bound DB writes**: Avoid writing presence heartbeats, typing indicators, or transient events to MongoDB on every tick; keep ephemeral state in Redis with TTLs.
6. **Sanitize & moderate**: Keep authentication, authorization, and `utils/moderation.js` checks intact on incoming socket events; guard against duplicate message delivery.
