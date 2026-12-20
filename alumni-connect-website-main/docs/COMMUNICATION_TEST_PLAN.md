# Alumnex Connect — Communication & WebRTC Test Plan

**Branch:** `feature/complete-communication-system`  
**Automated Suites Covered:** Backend (`backend/tests/`), Frontend (`frontend/src/`), Production Build (`react-scripts build`), ESLint, and Git diff whitespace sanity checks.

---

## 1. Automated Test Coverage Inventory

### A. Backend Suites (`backend/tests/`)
1. **`backend/tests/communicationSystem.test.js` (REST + DB + Live Socket.IO Server Integration):**
   - **Direct Messaging & Authorization**: Non-connection 403 denial, bidirectional block 403 denial, idempotency deduplication (`idempotencyKey`), audio voice-note & GPS location payloads.
   - **Decrypted Keyword Search (`GET /api/messages/search`)**: Verifies plaintext keyword retrieval over AES-256-GCM encrypted records.
   - **Read Receipts & Unread Tracking**: `GET /api/messages/unread-count`, `PUT /api/messages/conversation/:userId/read`, `GET /api/messages/:id/info`.
   - **Message Governance**: Star/unstar (`POST /:id/star`, `GET /starred`), pin/unpin (`POST /:id/pin`), 15-minute sender edit window enforcement (`PUT /:id`), per-user Delete for Me (`DELETE /:id?scope=me`) vs Delete for Everyone (`?scope=everyone`), and forward (`POST /:id/forward`).
   - **Conversation Preferences**: `PUT /api/messages/conversation/:targetId/preferences` (`isMuted`, `isArchived`, `isPinned`, `disappearingSeconds`, `draftText`) merged cleanly into `GET /api/messages/conversations`.
   - **Group Governance**: Creation, `announcementMode` non-admin restriction (`403`) vs admin send (`201`), multi-admin promote/demote, invite link generation, join by invite code, invite revocation (`404`), and group media gallery (`GET /group/:groupId/media`).
   - **ICE / TURN & SFU APIs**: `GET /api/calls/ice-config` (STUN fallback + HMAC-SHA1 Coturn ephemeral credentials without exposing `TURN_SHARED_SECRET`), `POST /api/calls/sfu-token` (`503` unconfigured fail-closed + `403` non-member block + signed HS256 LiveKit JWT generation), `GET /api/calls/history`.
   - **Real Socket.IO Transport & Signalling Auth**: Rejects bad JWTs, verifies `auth:refresh` identity check, confirms `message:send` callback ACK & deduplication, verifies offline-to-online `messages:delivered:bulk` reconciliation, proves `call:request` -> `call:incoming` -> `call:answer` -> `call:accepted` -> authorized `call:signal` -> `call:connected` -> `call:end` call-log persistence, rejects third-party spoofed `call:signal` injection (`call:error`), and enforces busy state (`reason: 'busy'`).

2. **`backend/tests/messageEncryption.test.js`:**
   - AES-256-GCM AEAD schema getter/setter encryption & decryption.
   - Fail-closed tamper detection (`authTag` alteration returns `null`).
   - Lossless backwards-compatibility with legacy AES-256-CBC ciphertexts and rotated keys.
   - Colons in plaintext preservation & fail-closed production env validation.

3. **Existing Security & Platform Suites:**
   - `userBlockUnfollow.test.js`, `fcmNotification.test.js`, `phase1SecurityHardening.test.js`, `phase3SecurityHardening.test.js`, `phase4SecurityHardening.test.js`, `securityAuditHardening.test.js`, `rbac.test.js`, `auth.test.js`, `googleCalendar.test.js`, and remaining platform suites.

### B. Frontend Suites (`frontend/src/`)
1. **`frontend/src/pages/ChatAndCalls.test.js`:**
   - Renders `Chat` conversation list, opens conversation, dispatches messages via `emitWithAck`.
   - Persists unsent offline messages into `localStorage` (`alumnex_offline_msg_queue`) when `navigator.onLine === false` and Socket ACK fails.
   - Verifies `VoiceMessagePlayer` duration formatting, `1x` -> `1.5x` -> `2x` playback speed toggles, and download action.
   - Verifies `GroupAdminDrawerModal` Owner/Admin role pills, Announcement Mode toggle (`PUT /messages/group/:id`), invite controls, and SFU Group Call trigger.
   - Verifies `ForwardMessageModal` and `CallHistoryModal` dial-back triggers.
   - Verifies `VideoCallOverlay` incoming Video Call UI (Accept/Decline actions) and connected Voice Call UI (DTLS-SRTP status, TURN shield badge, quality badge, `<audio>` playback element, and End Call).
2. **Existing UI Suites**: `Layout.test.js`, `ConfirmDialog.test.js`, `ThemedToaster.test.js`, `CareerBoard.test.js`, `Calendar.test.js`, `DevPulse.test.js`, `Notifications.test.js`, `ThemeAndDashboard.test.js`, `UserProfile.test.js`, `safeUrl.test.js`.

---

## 2. Automated Execution Commands

```powershell
# Backend Jest (full regression + communication suite)
cd alumni-connect-website-main\backend
npm test

# Frontend ESLint (modified communication files)
cd alumni-connect-website-main\frontend
npx eslint src/pages/Chat.js src/pages/ChatAndCalls.test.js src/components/chat/ChatModals.js src/components/chat/VoiceNoteRecorder.js src/components/chat/VideoCallOverlay.js src/contexts/CallContext.js src/contexts/SocketContext.js --quiet

# Frontend Jest (full regression + chat/call suite)
$env:CI="true"; npm test -- --watchAll=false

# Frontend Production Build
npm run build
```

---

## 3. Manual E2E & Cross-Device Verification Matrix

| Scenario | Desktop Chrome | Desktop Edge / Firefox | Mobile Chrome (Android) | Capacitor Android APK |
|---|---|---|---|---|
| Login & Socket.IO auth connect | Required | Required | Required | Required |
| 1:1 Text message ACK + delivery/read ticks | Required | Required | Required | Required |
| Offline compose -> reconnect flush | Required | — | Required | Required |
| Voice note record -> waveform -> Cloudinary -> playback | Required | Required | Required (mic permission) | Required (`RECORD_AUDIO`) |
| 1:1 Voice Call across two networks (TURN relay) | Required | Required | Required (audio output) | Required (foreground WebView) |
| 1:1 Video Call + camera flip + mute + end | Required | Required | Required (camera flip) | Required (`CAMERA`) |
| Screen share in video call | Required | Required | *Not supported on mobile WebView* | *Not supported* |
| Group Announcement Mode & Admin promote/demote | Required | — | Required | Required |
| Group SFU call token launch (with `LIVEKIT_*` configured) | Staging/Prod | Staging/Prod | Staging/Prod | Staging/Prod |
| Background killed-app native ring screen | *Known future phase (needs Android ConnectionService/CallKeep); receives FCM missed-call push* | N/A | Receives Web Push / Notification | Receives FCM high-priority push |
