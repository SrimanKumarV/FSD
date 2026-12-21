# Alumnex Connect — Final Communication Gap & Defect Audit

**Audited Baseline Commit (`master`):** `a252bc2`  
**Working Feature Branch:** `feature/final-communication-hardening`  
**Audit Date:** 2026-12-21  
**Auditor Verification Rule:** Every finding below was verified directly in the `a252bc2` source tree rather than assumed from prior branch documentation.

---

## 1. Existing Working Implementations (Verified in Code)

### A. One-to-One WebRTC Calling & Signalling
- `backend/socket/socketHandler.js` implements server-authoritative `call:request`, `call:answer`, `call:connected`, `call:signal`, and `call:end` gated against MongoDB `CallRecord` (`ringing` / `connecting` / `connected`), per-user rate limiting (`15` calls/min), bidirectional block checks (`getBlockRelationship`), stale ringing expiry (`ringExpiresAt`), busy detection, offline missed-call push notifications, server-computed call duration, idempotent `call-log` `Message` creation (`calllog_${callId}`), and disconnect teardown.
- `frontend/src/contexts/CallContext.js` implements a 14-state call lifecycle (`idle` -> `requesting_media` -> `initiating` -> `ringing` -> `accepting` -> `connecting` -> `connected` -> `reconnecting` -> `ending` -> `ended|rejected|missed|busy|failed`), camera/audio toggles, front/rear camera switching (`replaceTrack`), screen sharing (`getDisplayMedia`), ICE candidate deduplication (`seenCandidatesRef`), candidate queuing before `remoteDescription`, periodic `RTCPeerConnection.getStats()` sampling (`candidateType`, `rttMs`), and `LiveKit` trigger integration (`startGroupCall`).
- `frontend/src/components/chat/VideoCallOverlay.js` renders incoming/outgoing/connected screens, audio-only non-`display:none` `<audio>` element for mobile WebView compatibility, `setSinkId()` audio output menu, Picture-in-Picture, fullscreen, and ICE/TURN/RTT network HUD.

### B. Twilio Network Traversal Service (NTS) TURN
- `backend/routes/calls.js` initializes the official `twilio` SDK (`twilio@^6.4.1`) via `twilio(TWILIO_API_KEY, TWILIO_API_SECRET, { accountSid: TWILIO_ACCOUNT_SID })`, calls `client.tokens.create({ ttl })` defaulting to `1800`s, enforces timeouts + bounded transient retries, caches strictly below expiry (`ttlSeconds - 60`, skipping cache for `<= 60`s), protects `GET /api/calls/ice-config` with `protect`, `iceConfigLimiter` (`429`), and `Cache-Control: no-store`, and reports sanitized health readiness via `getWebRtcReadiness()`.
- `CallContext.js` supports `?forceRelay=1` and `sessionStorage.alumnex_force_turn_relay`, filters to Twilio `turn:`/`turns:` URLs in relay-only mode, and fails closed when TURN credentials are unavailable or degraded.

### C. Shared Coordination Redis & Health
- `backend/utils/coordinationRedis.js` separates shared `SOCKET_REDIS_URL` (`@socket.io/redis-adapter`, presence, distributed cron locks, `notif:dedup:*`) from per-instance `REDIS_URL` (`backend/utils/cache.js`), sanitizes malformed URLs safely without startup crashes, and surfaces live `ping()` telemetry in `GET /api/health` and `backend/services/incidentService.js`.

### D. Capacitor Android Base
- `mobile-wrapper/android/app/src/main/AndroidManifest.xml` declares `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `ACCESS_NETWORK_STATE`, `BLUETOOTH_CONNECT`, `WAKE_LOCK`, `POST_NOTIFICATIONS`, and orientation `configChanges`.
- Capacitor `BridgeWebChromeClient` grants trusted-origin WebView camera/microphone `PermissionRequest` prompts once OS permissions are granted.

---

## 2. Missing Implementations & Source-Code Defects Discovered

| ID | Severity | Area | Exact Defect / Gap Found in `a252bc2` Source Code |
|---|---|---|---|
| **GAP-01** | **CRITICAL** | Group Calling (Section 5B/5E) | **No Incoming Group Call UI / Join-Decline Flow:** `POST /api/calls/sfu-token` emits `group:call:started`, but `CallContext.js` only pops an informational `notify.info(...)` toast. Eligible online group members have **no** incoming group-call card/ringing modal with caller name, group name, call type, live participant count, **Join** button, or **Decline** button, and cannot discover/join an active group call from the group chat banner. |
| **GAP-02** | **HIGH** | Group Calling (Section 5A/5C/5E) | **Duplicate Group Sessions & Incomplete Room Lifecycle:** Calling `POST /api/calls/sfu-token` repeatedly creates duplicate active `CallRecord` entries instead of joining the existing live group session or tracking active participants. There are no `/api/calls/group/:groupId/active`, `/api/calls/sfu-leave`, or `group:call:ended` / `group:call:participants` sync handlers, so participant count and `CallRecord` status (`connected` -> `ended`) never stay authoritative when users join/leave/decline. |
| **GAP-03** | **HIGH** | Group Calling UI (Section 5D) | **Missing Group Call Controls:** `LiveKitGroupCallModal.js` lacks a call duration counter, fullscreen toggle, explicit empty/loading connection polish, audio-only avatar state refinement, and `startGroupCall` triggers inside the main group chat header in `Chat.js` (currently hidden inside `GroupAdminDrawerModal`). |
| **GAP-04** | **HIGH** | Group Call Security (Section 5F) | **Removed Group Member Still Holds LiveKit Token:** When an admin removes a participant via `DELETE /api/messages/group/:groupId/participants/:memberId`, `routes/messages.js` emits `group:removed`, but `LiveKitGroupCallModal` does not disconnect on `group:removed` AND the backend does not attempt LiveKit `RoomService.RemoveParticipant` revocation to evict the user server-side from the SFU room immediately. |
| **GAP-05** | **HIGH** | Multi-Instance Redis Coordination (Section 6) | **No Presence TTL & Cross-Server Presence Overwrite Bug:** `coordinationRedis.setActiveUser` / `removeActiveUser` stores users in a single global hash (`active_users`) **without per-instance session tracking or expiry TTL**. If Backend A crashes (`SIGKILL`), ghost online entries persist permanently; if a user has connections on Backend A and Backend B and closes Backend A, Backend A calls `HDEL active_users userId` and falsely marks the user offline globally! Also `initSocketAdapter` lacks a duplicate-attach guard, and `GET /api/health` returns `status: 'ok'` in `production` even when `SOCKET_REDIS_URL` is unset/uncoordinated. |
| **GAP-06** | **MEDIUM** | 1:1 WebRTC Reliability (Section 3A–D) | **Offer Collision Rollback & Race Gaps:** In `CallContext.js`, polite peer SDP collision (`offerCollision && !isInitiator`) skips calling `setLocalDescription({ type: 'rollback' })` before `setRemoteDescription(signal)`; incoming `call:signal` (`offer`) arriving before `acceptCall()` finishes `getUserMedia` can create a trackless `RTCPeerConnection`; `CallContext` ignores duplicate same-`callId` rings inadequately, lacks caller/target avatar (`photo`) propagation, lacks `devicechange` mid-call device-removal/audio-output refresh listeners, and lacks visibility-change foreground ICE recovery checks. |
| **GAP-07** | **MEDIUM** | WebRTC & Signalling Validation (Section 8) | **Input & Auth Hardening Gaps:** `POST /api/calls/sfu-token` lacks a dedicated rate limiter (`sfuTokenLimiter`); `POST /api/calls/telemetry` / `call:request` / `user:away` / `user:back` need strict payload validation & Socket visibility state updates (`lastSeen` / away state in `coordinationRedis`); caller-side `startCall` offline feedback should rely cleanly on server ACK (`offline` / `busy`) with clear terminal UI state. |
| **GAP-08** | **MEDIUM** | Android Mobile Calling (Section 7) | **Foreground Wake-Lock & Audio Routing on Native WebView:** While `AndroidManifest.xml` grants `WAKE_LOCK` and `MODIFY_AUDIO_SETTINGS`, `MainActivity.java` lacks a Capacitor/WebView screen-keep-awake or audio-mode bridge (`FLAG_KEEP_SCREEN_ON` during active calls in JS/native), and `VideoCallOverlay`/`CallContext` needs Web `wakeLock` fallback (`navigator.wakeLock`) + active audio-routing resilience. **Native OS ConnectionService / Telecom lock-screen incoming UI remains unimplemented without custom native Capacitor plugin modules.** |
| **GAP-09** | **MEDIUM** | Testing & Documentation (Sections 10–14) | Missing automated tests for: full 1:1 call answer/reject/end/disconnect/missed flows, multi-instance presence instance-isolation & TTL expiry, incoming group call modal + join/decline + 3/5 participants + late join + host/participant leave + removed-member eviction, and security tests for `sfu-token` rate limits & LiveKit eviction. Required `FINAL_*` documentation suite not yet created. |

---

## 3. Security & Infrastructure Dependencies Summary

- **External Credentials Pending (Cannot Be Verified Against Live Media Without Provisioning):**
  - `TWILIO_ACCOUNT_SID` (`AC...`), `TWILIO_API_KEY` (`SK...`), `TWILIO_API_SECRET` (real TURN relay candidate pairs on dual networks).
  - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (real multi-participant LiveKit SFU media routing & `RoomService.RemoveParticipant` server-side eviction).
  - Valid read-write `SOCKET_REDIS_URL` across all 3 Render services (`alumnex-backend-backup`, `alumnex-backend-2`, `alumnex-backend-9y5t`).
- **MongoDB Indexes Preserved:** `messages.sender_1_idempotencyKey_1` and `chatgroups.inviteCode_1` are confirmed **READY** in `alumnex-connect` (`SRIMANcluster`) and must remain untouched.
