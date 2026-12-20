# Alumnex Connect — Communication System Audit Report

**Branch:** `feature/complete-communication-system` (from `main` @ `9d0730f`)  
**Repository:** `https://github.com/SrimanKumarV/FSD` (`alumni-connect-website-main/`)  
**Audit Date:** 2026-12-20  
**Scope:** Socket.IO transport & scaling, 1:1 & group messaging, file/media uploads, WebRTC voice & video calling, Capacitor Android compatibility, and cryptographic/signalling security.

---

## 1. Baseline Verification Results (Pre-Change)

Captured on clean branch `feature/complete-communication-system` before modifying any communication code:

| Check | Command | Outcome | Scope / Notes |
|---|---|---|---|
| Backend Jest Suite | `cd backend && npm test` | **PASS** — `19/19` suites, `229/229` tests | Emits 2 Mongoose duplicate index warnings on `Message` (`sender+receiver`, `conversationId+createdAt`) |
| Frontend Jest Suite | `cd frontend && CI=true npm test -- --watchAll=false` | **PASS** — `10/10` suites, `25/25` tests | Zero communication UI tests currently exist for `Chat.js`, `SocketContext.js`, or `CallContext.js` |
| Frontend Production Build | `cd frontend && npm run build` | **PASS** — `Compiled successfully` | `main.a4c7058a.js` (`239.67 kB` gzip) |

---

## 2. Files Inspected (Source of Truth)

### Frontend
- `frontend/src/pages/Chat.js` (1,471 lines)
- `frontend/src/contexts/SocketContext.js` (186 lines)
- `frontend/src/contexts/CallContext.js` (441 lines)
- `frontend/src/components/chat/VideoCallOverlay.js` (291 lines)
- `frontend/src/utils/api.js` (546 lines)
- `frontend/src/contexts/AuthContext.js` (154 lines)
- `frontend/src/hooks/useAuthActions.js` (321 lines)

### Backend
- `backend/server.js` (349 lines)
- `backend/socket/socketHandler.js` (697 lines)
- `backend/models/Message.js` (515 lines)
- `backend/models/ChatGroup.js` (35 lines)
- `backend/routes/messages.js` (865 lines)
- `backend/routes/upload.js` (36 lines)
- `backend/config/cloudinary.js` (64 lines)
- `backend/middleware/auth.js` (340 lines)
- `backend/utils/cache.js` (313 lines)
- `backend/utils/encryption.js` (165 lines)
- `backend/tests/messageEncryption.test.js` (70 lines)

### Mobile / Deployment
- `mobile-wrapper/capacitor.config.json`
- `mobile-wrapper/android/app/src/main/AndroidManifest.xml`
- `mobile-wrapper/android/app/src/main/java/com/alumnex/connect/MainActivity.java`
- `mobile-wrapper/package.json`
- `render.yaml`

---

## 3. Confirmed Working Features

1. **Socket.IO Authentication Middleware (`backend/socket/socketHandler.js:16-55`)**:
   - Validates JWT tokens from `socket.handshake.auth.token`, `headers.authorization`, or `token` cookie (`HS256`), verifies user exists and is active, and joins personal room `socket.join(userId)` (`socketHandler.js:84`).
2. **Basic 1:1 Text Persistence & AES-256-CBC Read/Write Compatibility (`backend/models/Message.js:85-165`, `tests/messageEncryption.test.js`)**:
   - Encrypts stored `content` via Mongoose setter/getter and maintains backwards-compatible decryption across rotated keys and historical salt fallback.
3. **DM Block Enforcement (`socketHandler.js:212-220`, `backend/routes/messages.js`, `tests/userBlockUnfollow.test.js`)**:
   - Bidirectional block checks prevent blocked users from sending DMs or initiating `call:request`.
4. **Cloudinary Signed Multer Upload Route (`backend/routes/upload.js`, `backend/config/cloudinary.js`)**:
   - Authenticated `POST /api/upload` with rate limiter (`uploadLimiter`), `10MB` file limit, extension & MIME allowlist for `jpg/png/webp/mp4/webm/mov/pdf/doc/docx`.
5. **Group Admin Participant Management (`backend/routes/messages.js` `POST /group/:groupId/participants`, `DELETE /group/:groupId/participants/:memberId`)**:
   - Populates group admin & members and emits live `group:updated` / `group:removed` events.
6. **Recent 1:1 Call Media Fixes (`CallContext.js`, `VideoCallOverlay.js`)**:
   - Unmuted remote `<video>`, non-`display:none` `<audio>` element for voice calls, `e.streams[0]` track binding, and SDP/ICE serialization.

---

## 4. Critical Bugs & Architectural Weaknesses Found

### Severity Classification Legend
- **CRITICAL:** Breaks core communication functionality, causes crashes, or enables unauthorized access / cross-user spoofing.
- **HIGH:** Causes message loss, silent failures, cross-instance splits, or blocks mobile/NAT users.
- **MEDIUM:** Missing WhatsApp parity features, inconsistent state, or schema/index inefficiencies.
- **LOW:** DX/log noise or minor UX limitations.

### A. Socket.IO & Cross-Instance Transport
| ID | Severity | Finding & Exact Location | Root Cause & Impact |
|---|---|---|---|
| **SIO-01** | **CRITICAL** | **Multi-instance Render split-brain without mandatory Redis** (`backend/server.js:60-71`, `utils/cache.js:19-52`, `api.js:42-46`) | Frontend load-balances across **3 Render backends** (`alumnex-backend-backup`, `alumnex-backend-2`, `alumnex-backend-9y5t`), while `cache.js` defaults to an in-memory noop `mockClient` if `REDIS_URL` is unset. Users on Backend A cannot receive `message:received`, `call:incoming`, or `users:online` events from Backend B; `io.in(receiverId).fetchSockets()` reports `'User is offline'`. |
| **SIO-02** | **HIGH** | **Cross-site HttpOnly cookie WebSocket auth gap & stale handshake token** (`SocketContext.js:37-43`, `AuthContext.js:94`) | `SocketContext` initializes `io(...)` only when `user` identity changes and reads `mobileTokenStore.get()` once. On cross-site deployments (`*.onrender.com`), third-party cookie restrictions can strip the `token` cookie on WS upgrades; if `localStorage` lacks the token or token refreshes, Socket.IO fails with `No token provided`. |
| **SIO-03** | **HIGH** | **Zero Socket ACK / No Idempotency Key / Fake Delivery Guarantees** (`SocketContext.js`, `Chat.js`, `socketHandler.js:110-287`) | `socket.emit('message:send', payload)` uses fire-and-forget with no `ack(res)` callback, no `clientTempId` / `idempotencyKey`, and no failed-send retry or offline queue. Duplicate tabs or reconnect retries can double-insert messages. |
| **SIO-04** | **MEDIUM** | **Dead Event `join-user-room` & Duplicate `connect` Handler** (`SocketContext.js:46, 93-96`) | Frontend emits `'join-user-room'`, which has **zero listener** in `socketHandler.js`. Duplicate `'connect'` listeners add noise and state transitions. |
| **SIO-05** | **MEDIUM** | **Inconsistent Group Room Broadcasting** (`socketHandler.js:180-201` vs `320, 349, 462-485`) | `message:send` emits to each member's `userId` room (works without `room:join`), whereas `message:react` and `socketHandler`'s `message:unsend` emit to `group_${groupId}`, which `Chat.js` **never joins** via `room:join` -> silent event drops in group reactions/unsends via socket. |

### B. Messaging Persistence, Receipts, Media & Search
| ID | Severity | Finding & Exact Location | Root Cause & Impact |
|---|---|---|---|
| **MSG-01** | **CRITICAL** | **Broken Bulk Read Receipt Mutation & Group Crash** (`backend/routes/messages.js:551, 566-588`, `Message.js:292`) | `PUT /conversation/:userId/read` pushes bare `req.user.id` into `readBy` (schema expects `{ user: ObjectId, readAt: Date }`), sets nonexistent top-level `readAt`, never sets `status: 'read'`, and emits no Socket event. Later calls to `isReadByUser()` (`read.user.equals(...)`) can throw `TypeError`! Furthermore `PUT /:id/read` accesses `message.receiver.toString()` without null check, crashing on group/global messages. |
| **MSG-02** | **CRITICAL** | **Buggy `Message.searchMessages` Method Signature Mismatch** (`routes/messages.js:809-816` vs `Message.js:492-506`) | Route calls `Message.searchMessages(q, { userId, conversationId, ... })` while model defines `searchMessages(userId, searchTerm, page, limit)`, passing `q` into `sender: q` -> **Search crashes with Mongoose CastError!** Also encrypted content (`iv:cipherHex`) **cannot** be searched via `$regex` on MongoDB ciphertext! |
| **MSG-03** | **CRITICAL** | **Non-existent `Message.getUnreadCount` Static Called on Route** (`routes/messages.js:830`) | `GET /api/messages/unread-count` calls `Message.getUnreadCount(req.user.id)`, which **does not exist** anywhere in `backend/models/Message.js` -> **always returns `500`!** |
| **MSG-04** | **HIGH** | **Audio / Voice Notes Blocked by Upload Allowlist** (`backend/config/cloudinary.js:13-29`) | `ALLOWED_EXTENSIONS` & `ALLOWED_MIME_TYPES` exclude all audio MIME types (`audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav`, `audio/aac`), blocking voice-note recording uploads at Multer validation. |
| **MSG-05** | **HIGH** | **Socket `message:send` Bypasses Encryption & Decryption Consistency / Silent `isDelivered`** (`Message.js:319`, `routes/messages.js:183`) | `status: 'delivered'` (`markAsDelivered()`) is never triggered when recipients receive or reconnect; REST `POST /api/messages` rejects `messageType: 'call-log'`; `Chat.js:1164` calls `JSON.parse(message.content)` inside JSX 4 times without `try/catch` (one corrupt/unencrypted call-log crashes the entire Chat UI!). |
| **MSG-06** | **MEDIUM** | **Duplicate Indexes on `Message` Schema** (`Message.js:222, 279-280, 512-513`) | `conversationId: { index: true }` + two separate `schema.index` blocks declare duplicate `{ conversationId: 1, createdAt: -1 }` and `{ sender: 1, receiver: 1 }` indexes. |
| **MSG-07** | **MEDIUM** | **Missing WhatsApp Messaging Features** | Missing: message delivery (`pending/sent/delivered/read/failed`), offline outbound queue + draft persistence, infinite scroll pagination UI (`page=1` only), voice note recorder/waveform/speed player, delete-for-me vs delete-for-everyone, star/pin messages, multi-select/forward UI, mute/archive/pin chats, disappearing/scheduled message UI, location & contact cards, group invite links, multi-admin promote/demote, admin-only announcement mode, and group media/docs gallery. |

### C. WebRTC Calling & Signalling
| ID | Severity | Finding & Exact Location | Root Cause & Impact |
|---|---|---|---|
| **CALL-01** | **CRITICAL** | **Zero Server-Side `CallSession` Authorization on `call:answer`, `call:signal`, `call:end`** (`socketHandler.js:581-604`) | Backend blindly relays `call:answer`, `call:signal` (SDP/ICE), and `call:end` to any arbitrary `targetId` supplied by any logged-in socket without verifying an active call session exists between caller and callee. |
| **CALL-02** | **CRITICAL** | **No Managed / Time-Limited TURN Server Architecture** (`CallContext.js:14-27`) | Uses only public STUN servers unless static frontend env vars `REACT_APP_TURN_*` are baked into the public JS bundle (exposing permanent TURN secrets if set!). Calls across symmetric NATs / mobile carrier LTE/5G networks fail ICE negotiation without short-lived HMAC REST/ephemeral TURN credentials from the backend. |
| **CALL-03** | **CRITICAL** | **Missing Android Runtime Permissions & `WebChromeClient.onPermissionRequest` in `MainActivity.java`** (`mobile-wrapper/.../MainActivity.java`) | Although `AndroidManifest.xml` declares `CAMERA` & `RECORD_AUDIO`, `MainActivity` does not grant runtime permissions or ensure WebView `PermissionRequest` (`RESOURCE_AUDIO_CAPTURE` / `RESOURCE_VIDEO_CAPTURE`) succeeds seamlessly in Capacitor APK. Also no background incoming call push wake-up (FCM data push / CallKeep notification) exists when APK is backgrounded. |
| **CALL-04** | **HIGH** | **Incomplete Call State Machine & Race Conditions** (`CallContext.js`) | `CallContext` uses only 4 states (`idle | ringing | outgoing | connected`) and sets `'connected'` immediately on `call:answer` rather than differentiating `accepting` / `connecting` / `connected` / `reconnecting` / `failed`. No ring timeout for missed calls (caller rings indefinitely if callee tab closed mid-ring), and ICE glare/offer collisions have no polite/impolite peer handling. |
| **CALL-05** | **HIGH** | **Missing Camera Switch, Screen Share, Output Device, Persistent `CallHistory` & Group SFU** (`CallContext.js`, `VideoCallOverlay.js`) | Cannot flip front/rear cameras on mobile (`facingMode`), share screen (`getDisplayMedia`), select speaker/audio device, switch video<->audio cleanly, persist authoritative call records/duration server-side (`CallHistory`), or host multi-user group calls via SFU (LiveKit). |

### D. Security & Cryptographic Audit
| ID | Severity | Finding & Exact Location | Root Cause & Impact |
|---|---|---|---|
| **SEC-01** | **HIGH** | **Unauthenticated AES-256-CBC + Silent Plaintext Fallback in `Message.js`** (`Message.js:85-135` vs `utils/encryption.js`) | Unlike Google Calendar tokens (`utils/encryption.js` already upgraded to authenticated **AES-256-GCM**), chat `Message.js` still uses unauthenticated **AES-256-CBC** (`iv:cipherHex`) with 32-byte zero-padded key slicing and silently returns raw plaintext `catch (err) { return text; }` if encryption throws. |
| **SEC-02** | **MEDIUM** | **Distinction: In-Transit vs At-Rest vs E2EE** | Transport uses HTTPS/WSS (`in-transit`); server encrypts MongoDB records (`at-rest` via KMS/env key). Because the server also searches/indexes/decrypts messages for multi-device history and moderation (`containsProfanity`), true zero-knowledge Signal Protocol E2EE is mutually exclusive with server-side profanity scanning unless migrated to client-side keypairs + X3DH/Double Ratchet (`docs/COMMUNICATION_SECURITY.md` documents the architectural trade-off). |
| **SEC-03** | **LOW** | **Call Signalling Spoofing & Rate Limiting** | `call:request` lacks rate limiting per user/minute and lacks expiry TTL on pending ringing state. |

---

## 5. Phased Implementation Roadmap

1. **Phase 1 (Complete):** Baseline capture, feature branch creation, full dependency & event audit (`docs/COMMUNICATION_SYSTEM_AUDIT.md`, `docs/COMMUNICATION_ARCHITECTURE.md`).
2. **Phase 2:** Fix messaging reliability — `Message.js` schema indexes & static helpers (`getUnreadCount`, safe `searchMessages` decryption filter, `markAsDelivered`), proper `readBy` persistence, Socket ACKs with `clientTempId` idempotency, delivery states (`pending/sent/delivered/read/failed`), offline outbound queue, infinite-scroll pagination, and dead-event cleanup.
3. **Phase 3:** Full message actions & preferences — delete-for-me vs delete-for-everyone, message edit audit metadata, star, pin, forward to multiple chats, multi-select, message delivery/read info sheet, reply jump, mute/archive/pin/unread filters, disappearing & scheduled messages, location & contact sharing, link metadata previews.
4. **Phase 4:** Media & Voice Notes — extend `cloudinary.js`/`upload.js` for audio (`webm/ogg/mp4/mpeg/wav/aac`), build real `MediaRecorder` voice-note recorder (pause/resume/waveform/preview/speed playback), multi-image gallery, video preview, PDF viewer, upload progress & cancellation.
5. **Phase 5:** Full Group Chat System — extend `ChatGroup.js` with `admins[]`, `inviteCode`, `announcementMode` (admin-only posting), `description`, `avatar`; backend invite-join/revoke, promote/demote admins, group mentions, replies, reactions, media/docs gallery, and group read receipts.
6. **Phase 6 & 7 & 8:** Secure Call Signalling + Authoritative `CallSession`/`CallHistory` + Dynamic Ephemeral TURN Endpoint (`GET /api/calls/ice-config`) + Rebuilt WebRTC 14-State Machine (`CallContext.js`) + One-to-One Voice & Video Calling (camera flip, screen share, audio output selection, glare handling, ICE restart, 45s ring timeout, persistent server call history).
7. **Phase 9:** Group Calling with SFU (LiveKit integration design + backend room token generator + frontend SFU integration module + deployment/cost doc `docs/GROUP_CALL_IMPLEMENTATION.md`).
8. **Phase 10:** Android Capacitor compatibility (`MainActivity.java` runtime `CAMERA`/`RECORD_AUDIO` + `WebChromeClient.onPermissionRequest`, foreground/background lifecycle, FCM incoming call notification handling).
9. **Phase 11:** Chat Security Hardening — upgrade `Message.js` to **AES-256-GCM** (`v2:iv:tag:cipher`) with lossless legacy CBC backwards compatibility, no silent plaintext fallback on active encrypt errors, call signalling authorization & rate limiting, security tests, `docs/COMMUNICATION_SECURITY.md`.
10. **Phase 12:** Comprehensive automated Jest/Supertest/RTL tests, regression checks, `docs/COMMUNICATION_TEST_PLAN.md`, `docs/COMMUNICATION_DEPLOYMENT.md`, and final verification report.
