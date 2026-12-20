# Alumnex Connect — WhatsApp-Level Messaging Implementation

**Branch:** `feature/complete-communication-system`  
**Audit Baseline:** Follows all issues identified in `docs/COMMUNICATION_SYSTEM_AUDIT.md` (`MSG-01..07`, `SIO-02..05`).

---

## 1. Architecture & Delivery State Machine

Alumnex Connect replaces fire-and-forget messaging with **server-confirmed idempotent delivery**:

| State | Owner | Trigger | UI Indicator |
|---|---|---|---|
| `pending` | Frontend (`Chat.js`) | Optimistic insert using `clientTempId` (`idempotencyKey`) prior to ACK | Clock icon |
| `sent` | Backend (`socketHandler.js` / `POST /api/messages`) | Message encrypted & persisted in MongoDB; Socket ACK `{ ok: true, message }` returned | Single check (`Check`) |
| `delivered` | Backend (`socketHandler.js`) | Recipient has active sockets or connects later (`messages:delivered:bulk`) | Double gray check (`CheckCheck`) |
| `read` | Backend (`routes/messages.js` / `socketHandler.js`) | Recipient opens chat / acknowledges `message:read` or `PUT /conversation/:userId/read` | Double blue check (`CheckCheck`) |
| `failed` | Frontend (`Chat.js`) | ACK timeout / server error when online; queued to `localStorage` if `navigator.onLine === false` | Retry icon & error banner |

### Multi-Tab & Offline Guarantees
- **Idempotency Index (`backend/models/Message.js`)**: Compound unique index on `{ sender: 1, idempotencyKey: 1 }` with `partialFilterExpression: { idempotencyKey: { $type: 'string' } }`. Duplicate socket retries or double-submissions return the existing persisted message instead of inserting duplicates or throwing `E11000` on messages without `idempotencyKey`.
- **Offline Queue (`Chat.js`)**: When `navigator.onLine === false` or Socket ACK fails offline, outbound payloads remain in `localStorage` under `alumnex_offline_msg_queue` and automatically flush sequentially upon Socket reconnect.
- **Draft Preservation (`Chat.js`)**: Unsent drafts per conversation persist in `localStorage` (`alumnex_chat_drafts`) and restore cleanly when switching back, alongside optional server sync via `PUT /api/messages/conversation/:targetId/preferences`.
- **Reconnect Reconciliation (`backend/socket/socketHandler.js`)**: On WebSocket connect, any `'sent'` messages addressed to the connecting user are transitioned in bulk to `'delivered'` with `deliveredTo[]` timestamps, and senders receive `messages:delivered:bulk`.

---

## 2. Database Models Implemented / Upgraded

### `backend/models/Message.js`
- **Encryption**: Upgraded to **AES-256-GCM AEAD** (`iv24:authTag32:encryptedHex`) with fail-closed `authTag` tampering checks, while preserving lossless decryption of historical 2-part AES-256-CBC messages (`LEGACY_ENCRYPTION_KEYS`, `GOOGLE_CALENDAR_ENCRYPTION_KEY`, etc.).
- **Rich Message Types**: `'text'`, `'image'`, `'video'`, `'audio'`, `'file'`, `'link'`, `'location'`, `'contact'`, `'system'`, `'call-log'`.
- **Media & Structured Payloads**: `attachments[]` (`fileName`, `fileUrl`, `fileType`, `fileSize`, `mimeType`, `durationSeconds`, `thumbnail`, `publicId`), `location` (`lat`, `lng`, `label`), `sharedContact`, `linkPreview`.
- **User Actions & Lifecycle**: `starredBy[]`, `deletedFor[]` (Delete for Me), `metadata.isDeleted` (Delete for Everyone), `metadata.isEdited` / `metadata.editHistory[]` (15-minute sender edit window), `isPinned` / `pinnedAt` / `pinnedBy`, `deliveredTo[]`, `readBy[]`, and `expiresAt` MongoDB TTL index (`expireAfterSeconds: 0`) for disappearing messages.
- **Fixed Static Methods**: Added missing `Message.getUnreadCount(userId)` and fixed `Message.searchMessages(...)` to query scoped non-deleted messages and filter matches **after decryption** (avoiding Mongoose `CastError` and encrypted `$regex` misses).

### `backend/models/ChatGroup.js`
- Added multi-admin governance: `admins[]`, `isGroupAdmin(userId)`, `isGroupMember(userId)` helpers (Creator `admin` cannot be demoted).
- Added `inviteCode` (unique `partialFilterExpression`), `announcementMode` (restricts posting to group admins), and `pinnedMessages[]`.

### `backend/models/ConversationPreference.js`
- Unique index `{ user: 1, conversationId: 1 }` persisting per-user `isMuted`, `mutedUntil`, `isArchived`, `isPinned`, `pinnedAt`, `disappearingSeconds`, and `draftText`.

---

## 3. REST & Socket Features Implemented

- **Voice Note Recording & Playback (`frontend/src/components/chat/VoiceNoteRecorder.js`)**:
  - Uses browser `MediaRecorder` with codec negotiation (`audio/webm;codecs=opus`, `audio/webm`, `audio/ogg;codecs=opus`, `audio/mp4`), pause/resume, live Web Audio `AnalyserNode` waveform visualization, preview player, and Cloudinary upload (`POST /api/upload`, `alumnex_voice_notes` folder, 25 MB limit, codec parameter normalization in `backend/config/cloudinary.js`).
  - `VoiceMessagePlayer` renders scrubber progress, `1x` / `1.5x` / `2x` playback speed, and safe download control.
- **Group Governance (`backend/routes/messages.js` & `frontend/src/components/chat/ChatModals.js`)**:
  - `PUT /api/messages/group/:groupId` (name, description, announcementMode).
  - `POST /api/messages/group/:groupId/admins` & `DELETE /api/messages/group/:groupId/admins/:memberId`.
  - `POST /api/messages/group/:groupId/invite` (generate / revoke) & `POST /api/messages/group/join/:inviteCode`.
  - `GET /api/messages/group/:groupId/media` shared media & document gallery.
- **WhatsApp Conversation Controls (`Chat.js` & `ChatModals.js`)**:
  - Conversation tabs: **Direct**, **Groups**, **Unread**, **Archived**.
  - Pin, mute/unmute, archive/unarchive, disappearing message timer (`24h`, `7d`, `Off`), message forwarding (`ForwardMessageModal`), starred messages drawer (`StarredMessagesModal`), delivery/read receipts inspector (`MessageInfoModal`), multi-select actions, safe location sharing, and decrypted in-chat search (`GET /api/messages/search`).
- **Backwards Compatibility**: Preserves connection/follower DM authorization and bidirectional block filtering (`blockHelper.js`). Existing `/messages/global`, `/messages/conversation/:userId`, `/messages/start-chat`, and legacy `PUT /:id/read` / `DELETE /:id` default behavior remain intact.
