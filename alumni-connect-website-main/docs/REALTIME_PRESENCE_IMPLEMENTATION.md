# Alumnex Connect — Real-Time Presence Architecture & Implementation

**Branch:** `feature/fix-production-calling-and-presence`

---

## 1. Multi-Device Presence Data Model

Each Socket.IO connection registers an isolated session key in `backend/utils/coordinationRedis.js`:

- Redis Hash (`active_users_instances`): field `${userId}::${instanceId}::${sessionId}` where `sessionId === socket.id`.
- Payload fields:
  - `userId`, `sessionId`, `instanceId`, `userName`, `role`
  - `availability`: `'online' | 'away' | 'in_call'`
  - `lastSeen`: ISO-8601 timestamp
  - `expiresAtMs`: rolling TTL (`120s` default, renewed via periodic heartbeat)
- Legacy Hash (`active_users`): updated alongside `active_users_instances` for backwards compatibility and cleared only when the final session across all instances closes.

### Aggregation Rules (`aggregatePresenceEntries`)
When a user has multiple open tabs or mobile/web devices across different backend nodes:
- Status priority ranking: `in_call` (3) > `online` (2) > `away` (1) > `offline` (0).
- `activeSessions` sums all live non-expired sessions across instances.
- A user transitions to `offline` **only** when their remaining session count drops to zero across both local memory and Redis.

---

## 2. Read-Only Redis (`NOPERM`) Fallback Behavior

- When `coordinationRedis` detects `NOPERM` / `READONLY` or `isWritable() === false`:
  - `getActiveUsers()` merges live `localSessions` into the result set so locally connected users remain visible instead of returning an empty `[]`.
  - `coordStats.writable = false`, `coordStats.permissionDenied = true`, and `coordStats.status = 'failing'` prevent `/api/health` from falsely claiming cross-instance coordination is healthy.

---

## 3. Socket.IO Events & Server Synchronization

- `socket.on('connect')` binds listeners **synchronously** before async DB/Redis work (`initPresencePromise`), eliminating missed `get:users:online` snapshots.
- `get:users:online` awaits `initPresencePromise` so initial snapshots reflect the newly connected socket immediately.
- `user:away` / `user:back` / `in_call` transitions invoke `setSessionAvailability` and broadcast `user:presence` (`{ userId, userName, status, availability, activeSessions, lastSeen, timestamp }`).
- `disconnect` removes only the closing `socket.id` session, broadcasts `user:presence` if other sessions remain active, or updates `User.lastActive`, cleans up dangling calls, and emits `user:offline` + `user:presence` (`status: 'offline'`, `lastSeen`) when `remainingSessions === 0`.

---

## 4. Frontend Synchronization & UI Consumers

- **`frontend/src/contexts/SocketContext.js`**:
  - Maintains normalized `presenceMap` (`status`, `isOnline`, `lastSeen`, `activeSessions`) and backwards-compatible `onlineUsersMap` (`true` for `'online' | 'away' | 'in_call'`).
  - Exposes `getUserPresence(userId, fallbackUser)`, `socketDiagnostics`, and `useOptionalSocket()`.
  - Sends periodic `user:heartbeat` (`45s`) when visible and `user:away` / `user:back` on `visibilitychange`.
  - Attempts `/auth/refresh` on JWT-related `connect_error` before triggering server failover.
- **`frontend/src/utils/presence.js`**:
  - Shared `normalizePresenceId`, `resolvePresenceInfo`, `getPresenceMeta`, and `formatLastSeen`.
  - Consistent visual states: **Active now** (emerald green), **Away** (amber), **In a call** (indigo pulse), **Last seen / Offline** (gray).
- **Updated UI Components**:
  - `frontend/src/pages/Chat.js` (conversation list avatars & chat header status)
  - `frontend/src/pages/DefaultNetwork.js` & `frontend/src/pages/stitch/StitchNetwork.js` (directory cards & follow requests)
  - `frontend/src/pages/UserProfile.js` (profile avatar indicator & status pill)
  - `frontend/src/components/chat/ChatModals.js` (`GroupAdminDrawerModal` member rows)
