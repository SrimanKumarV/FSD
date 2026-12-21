# Alumnex Connect — Communication Security Architecture & Guarantees

**Branch:** `feature/complete-communication-system`  
**Audit Reference:** `docs/COMMUNICATION_SYSTEM_AUDIT.md` (`SEC-01`, `SEC-02`, `SEC-03`, `CALL-01..05`).

---

## 1. Encryption Model: Honest Distinction

Alumnex Connect clearly separates **transport security**, **authenticated encryption at rest**, and **client-held end-to-end encryption (E2EE)**:

| Layer | Mechanism Implemented | Threat Protected Against | Notes / Limits |
|---|---|---|---|
| **API & Signalling In-Transit** | HTTPS / TLS + `wss://` Socket.IO (`withCredentials: true`, JWT `HS256`) | Network sniffing, session hijacking | Requires TLS termination at Render/proxy |
| **Voice / Video Media** | WebRTC mandatory **DTLS-SRTP** (1:1 & LiveKit SFU) | Passive media eavesdropping in transit | P2P / TURN relays cannot decrypt DTLS-SRTP payloads |
| **Stored Messages (At-Rest AEAD)** | **AES-256-GCM** (`iv24:authTag32:encryptedHex`) in `backend/models/Message.js` | Database dump exposure & ciphertext tampering | Key managed server-side via `ENCRYPTION_KEY`; fails closed (`null`) if `authTag` is altered |
| **Legacy Historical Chats** | Read-only 2-part **AES-256-CBC** fallback across `ENCRYPTION_KEY`, `GOOGLE_CALENDAR_ENCRYPTION_KEY`, `LEGACY_ENCRYPTION_KEYS`, and legacy historical key | Zero breaking data loss after Phase 1 key hardening | Tested in `backend/tests/messageEncryption.test.js` |

### Why True E2EE (Signal Protocol / Double Ratchet) Was Not Forced Silently
True Signal-style E2EE requires per-device X3DH identity keys in IndexedDB/Keystore and prevents server-side profanity moderation (`containsProfanity`), multi-device plain history fetch, and server-side keyword search (`GET /api/messages/search`). Therefore, Alumnex Connect uses honest **Authenticated Encryption at Rest (AES-256-GCM)** rather than claiming client-side E2EE without Signal Protocol key exchange. If future compliance requires Signal-level E2EE, it can be introduced via opt-in Secret Chats using WebCrypto ECDH/HKDF with explicit trade-off disclosure.

---

## 2. Authentication, Authorization & Anti-Spoofing Controls

### Socket.IO Authentication & Live Refresh (`backend/socket/socketHandler.js`)
- `io.use(...)` validates JWT (`HS256`) from `handshake.auth.token`, `headers.authorization`, or `token` cookie, confirming `user.isActive && !user.isSuspended`.
- `auth:refresh` socket event validates refreshed JWTs and verifies `String(decoded.id) === userId` before replacing `socket.user`.

### WebRTC Signalling Authorization (`SEC-01` Fixed)
- Every `call:request` creates a persistent `CallRecord` (`ringing` / `missed` / `busy`), enforces bidirectional block checks (`getBlockRelationship`), and applies a **per-user sliding rate limit (15 calls/minute)**.
- `call:answer`, `call:signal`, and `call:end` call `findAuthorizedCallSession(callId, userId, targetId)`, querying MongoDB for an active `'ringing'`, `'connecting'`, or `'connected'` `CallRecord` owned by both users.
- Any third party attempting to inject forged SDP offers/ICE candidates into an ongoing call receives `call:error` (`Unauthorized or expired call signalling session`), verified by automated tests in `backend/tests/communicationSystem.test.js`.

### Ephemeral Relay & SFU Credentials (`backend/routes/calls.js`)
- `GET /api/calls/ice-config` enforces JWT auth (`protect`), per-user/IP rate limiting (`iceConfigLimiter`), and `Cache-Control: no-store`, generating short-lived Twilio Network Traversal Service (NTS) tokens via `twilio(TWILIO_API_KEY, TWILIO_API_SECRET, { accountSid: TWILIO_ACCOUNT_SID }).tokens.create({ ttl })` (defaulting to `1800s`) or HMAC-SHA1 Coturn credentials server-side. Cache entries never outlive token expiry (`ttl - 60s`), permanent credentials (`TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_ACCOUNT_SID`, `TURN_SHARED_SECRET`, `LIVEKIT_API_SECRET`) never leave the backend or leak into health diagnostics/logs, and relay-only calls (`?forceRelay=1`) fail closed when TURN credentials are unavailable instead of falling back silently to STUN.
- `POST /api/calls/sfu-token` checks `ChatGroup.isGroupMember()` (`403` for non-members) and derives LiveKit `roomAdmin` directly from `group.isGroupAdmin(req.user.id)`.

### Messaging, Groups & Uploads (`backend/routes/messages.js`, `backend/config/cloudinary.js`)
- **Announcement Mode**: Non-admins blocked (`403`) on both `POST /api/messages` and Socket `message:send`.
- **Delete Scopes**: `?scope=me` updates only `deletedFor` (`$addToSet`); `?scope=everyone` checks `message.sender === req.user.id` (`403` otherwise).
- **15-Minute Edit Window**: Enforced server-side on `PUT /api/messages/:id`.
- **Media Upload Allowlist**: Multer `fileFilter` validates extensions and MIME types (stripping codec suffixes like `audio/webm;codecs=opus`) up to `25 MB`, preventing script/executable uploads.
- **XSS / Safe External Links**: `CallLog` messages use structured `safeParseCallLog()`, and link/attachment opens pass through `getSafeExternalUrl()`.
