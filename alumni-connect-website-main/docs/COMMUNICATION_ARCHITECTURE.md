# Alumnex Connect — Communication Architecture & Dependency Map

## 1. Component & Module Dependency Map

```mermaid
flowchart LR
  subgraph Client["Frontend (React 18 + Capacitor WebView)"]
    AuthCtx["AuthContext.js / api.js"]
    SockCtx["SocketContext.js"]
    CallCtx["CallContext.js"]
    ChatUI["Chat.js (Timeline, Composer, Voice Notes, Group Drawer)"]
    CallUI["VideoCallOverlay.js (1:1 & SFU Overlay)"]
  end

  subgraph Backend["Backend Cluster (Express + Socket.IO @ Node.js)"]
    Server["server.js + Redis Adapter (@socket.io/redis-adapter)"]
    AuthMW["middleware/auth.js (protect, verified)"]
    SockHandler["socket/socketHandler.js (Events + Signalling Auth)"]
    MsgRoutes["routes/messages.js"]
    GroupRoutes["Group Endpoints (routes/messages.js)"]
    CallRoutes["routes/calls.js (ICE/TURN Config, Call History, LiveKit Tokens)"]
    UploadRoute["routes/upload.js + config/cloudinary.js"]
  end

  subgraph Data["Persistence & Real-Time Infra"]
    Mongo["MongoDB Atlas (Message, ChatGroup, CallHistory, Notification)"]
    Redis["Redis (Socket Adapter, active_users, CallSession TTL)"]
    Cloud["Cloudinary (Images, Video, Audio Voice Notes, Docs)"]
    TURN["TURN / STUN Relay + LiveKit SFU"]
  end

  AuthCtx -->|JWT / Cookies| SockCtx
  AuthCtx -->|Bearer / CSRF HTTP| MsgRoutes
  SockCtx <-->|WSS Events + ACKs| SockHandler
  CallCtx <-->|Call Signalling| SockHandler
  CallCtx -->|Fetch Short-Lived ICE Config| CallRoutes
  ChatUI -->|REST Media / Upload| UploadRoute
  ChatUI <-->|Events + Cache Sync| SockCtx
  CallUI <-->|MediaStreams| CallCtx
  SockHandler <--> Server
  Server <--> Redis
  SockHandler <--> Mongo
  MsgRoutes <--> Mongo
  CallRoutes <--> Mongo
  CallRoutes -->|HMAC Ephemeral Credentials / Room JWT| TURN
  UploadRoute <--> Cloud
```

---

## 2. Socket.IO Event Contract Map (Target Unified Spec)

### Connection & Presence
| Event | Direction | Payload / ACK | Backing Source |
|---|---|---|---|
| `users:online` | S -> C | Array of active user objects | `active_users` Redis Hash |
| `user:online` / `user:offline` | S -> All | `{ userId, userName, timestamp }` | `socketHandler.js` |
| `auth:refresh` | C -> S | `{ token }` (callback ACK) | Re-validates JWT without disconnect drop |

### Messaging (Guaranteed Delivery & Sync)
| Event | Direction | Payload / ACK | Persistence |
|---|---|---|---|
| `message:send` | C -> S (ACK) | `{ receiverId, content, messageType, attachments, replyTo, clientTempId, expiresInSeconds, location, sharedContact, scheduledFor }` -> `ack({ ok, message, error })` | `Message` (`idempotencyKey = clientTempId`) |
| `message:sent` | S -> Sender tabs | `{ message, clientTempId, timestamp }` | Multi-tab reconciliation |
| `message:received` | S -> Recipients | `{ message, timestamp }` | Personal room `userId` |
| `message:delivered` | C -> S -> Sender | `{ messageId }` / `{ conversationId }` -> `status: 'delivered'` | `Message.status` |
| `message:read` | C -> S -> Sender | `{ messageId, conversationId }` -> `readBy[]` + `status: 'read'` | `Message.readBy`, `status` |
| `message:edited` | S -> Participants | `{ messageId, content, metadata, senderId, receiverId, groupId }` | `PUT /api/messages/:id` |
| `message:unsent` | C -> S / S -> C | `{ messageId, senderId, receiverId, groupId, deletedBy }` | `DELETE /api/messages/:id` |
| `message:reacted` | S -> Participants | `{ messageId, reactions }` | `Message.reactions` |
| `typing:start` / `typing:stop` / `recording:start` / `recording:stop` | C -> S -> Recipient/Group | `{ receiverId }` -> `{ userId, userName, conversationId }` | Ephemeral |

### Authorized WebRTC Signalling (Server-Authoritative `CallSession`)
| Event | Direction | Payload | Validation |
|---|---|---|---|
| `call:request` | C -> S | `{ callId, receiverId, callerName, isVideo }` | Not self, not blocked, receiver online/push-notified, rate-limited, creates `CallSession` |
| `call:ringing` | S -> Caller | `{ callId, receiverId, state: 'ringing' }` | Confirmed active session |
| `call:incoming` | S -> Callee | `{ callId, callerId, callerName, isVideo }` | Delivered to callee's user room |
| `call:answer` | C -> S | `{ callId, callerId }` | Verifies `CallSession(callId)` matches `[callerId, userId]`; transitions to `connecting` |
| `call:accepted` | S -> Caller | `{ callId, calleeId }` | Callee accepted invitation |
| `call:signal` | C -> S -> Peer | `{ callId, targetId, signal }` | Drops unless active `CallSession(callId)` owns both `userId` and `targetId` |
| `call:end` | C -> S -> Peer | `{ callId, targetId, reason, durationSeconds }` | Closes `CallSession`, persists `CallHistory` & call-log `Message` |

---

## 3. HTTP REST Endpoints Inventory (Messaging, Uploads, Groups, Calling)

- **Messaging (`backend/routes/messages.js`):**
  - `GET /api/messages/conversations` (supports `unreadOnly`, `archived`)
  - `GET /api/messages/conversation/:userId` (supports cursor/page pagination)
  - `GET /api/messages/global`
  - `GET /api/messages/search` (decrypts scoped messages safely for matching text)
  - `GET /api/messages/unread-count` (implemented via `Message.getUnreadCount`)
  - `POST /api/messages` (supports `text`, `image`, `video`, `audio`, `file`, `link`, `location`, `contact`, `call-log`, scheduled & disappearing TTL)
  - `PUT /api/messages/:id` (sender within 15 min)
  - `DELETE /api/messages/:id` (query `?scope=me|everyone`, defaults to `everyone` for backwards compatibility)
  - `PUT /api/messages/:id/read`, `PUT /api/messages/conversation/:userId/read`
  - `POST /api/messages/:id/reactions`, `POST /api/messages/:id/forward`
  - `POST /api/messages/:id/star`, `POST /api/messages/:id/pin`, `GET /api/messages/starred`
  - `PUT /api/messages/conversation/:targetId/preferences` (mute, archive, pin, disappearing duration)
  - **Groups:** `POST /group`, `PUT /group/:groupId`, `POST /group/:groupId/participants`, `DELETE /group/:groupId/participants/:memberId`, `POST /group/:groupId/admins`, `DELETE /group/:groupId/admins/:memberId`, `POST /group/:groupId/invite`, `POST /group/join/:inviteCode`
- **Uploads (`backend/routes/upload.js`):**
  - `POST /api/upload` (supports images, video, PDF/docs, AND voice notes: `webm/ogg/mp4/mpeg/wav/aac`)
- **Calling & ICE (`backend/routes/calls.js`):**
  - `GET /api/calls/ice-config` (returns STUN + short-lived HMAC TURN credentials generated server-side, never exposing static secrets in frontend JS)
  - `GET /api/calls/history` (user call history with missed/answered/rejected/durations)
  - `POST /api/calls/sfu-token` (LiveKit JWT room token generator for group calls when LiveKit env vars are configured; clear configuration status otherwise)
