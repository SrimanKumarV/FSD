# Alumnex Connect — 1:1 WebRTC Voice & Video Calling Implementation

**Branch:** `feature/complete-communication-system`  
**Core Files:** `frontend/src/contexts/CallContext.js`, `frontend/src/components/chat/VideoCallOverlay.js`, `backend/routes/calls.js`, `backend/socket/socketHandler.js`, `backend/models/CallRecord.js`.

---

## 1. Root Causes Fixed from Audit

1. **Unprotected Signalling (`CALL-02` / `SEC-01`)**: `call:signal` previously relayed arbitrary SDP/ICE blobs between any two user IDs. Signalling is now strictly gated by an active server-side `CallRecord` session matching `[caller, callee]` in status `'ringing'`, `'connecting'`, or `'connected'`.
2. **Hardcoded STUN Only (`CALL-01`)**: Added `GET /api/calls/ice-config` to mint dynamic short-lived TURN credentials server-side (Coturn HMAC-SHA1 ephemeral credentials or Managed TURN API) without ever bundling TURN shared secrets into frontend JS.
3. **Fake/Client-Computed Call Logs (`CALL-05`)**: Moved duration calculation and `call-log` `Message` creation to `socketHandler.js` on `call:end` (computed from server `answeredAt` timestamp), persisting `CallRecord` records queryable via `GET /api/calls/history`.
4. **Mobile Audio & Autoplay Dropouts**: Fixed hidden/muted `<audio>` issues in `VideoCallOverlay.js` by rendering a non-`display:none` `<audio autoPlay playsInline>` element with `setSinkId()` audio output switching and explicit `.play()` invocation on remote stream attach.

---

## 2. 14-State Client Call Lifecycle (`CallContext.js`)

`CallContext.js` implements a deterministic 14-state machine while deriving the legacy 4-state `callStatus` (`idle`, `ringing`, `outgoing`, `connected`) for UI backwards compatibility:

1. `idle` -> No active call
2. `requesting_media` -> Acquiring local mic/camera permissions
3. `initiating` -> Fetching ephemeral ICE config (`GET /api/calls/ice-config`) & emitting `call:request` with ACK
4. `ringing` -> Outgoing ring awaiting remote peer (`45s` caller ring timeout) OR incoming call invitation
5. `accepting` -> Callee acquiring media & emitting `call:answer`
6. `connecting` -> WebRTC SDP offer/answer & ICE negotiation in progress
7. `connected` -> ICE/DTLS connected (`call:connected` notified to server)
8. `reconnecting` -> ICE state entered `'disconnected'`; triggers `pc.restartIce()` within grace window before failing
9. `ending` -> Local hangup cleanup
10. `ended` -> Clean call teardown
11. `rejected` -> Callee declined incoming call
12. `missed` -> Unanswered timeout or offline recipient
13. `busy` -> Target user already in an active `ringing`/`connecting`/`connected` `CallRecord`
14. `failed` -> Media device error or unrecoverable ICE failure

---

## 3. WebRTC Media & Reliability Safeguards

- **Ephemeral ICE / TURN (`backend/routes/calls.js`)**:
  - **Option A — Coturn Shared Secret (`use-auth-secret`)**: Generates `username = "${unixExpiry}:${userId}"` and `credential = HMAC-SHA1(username, TURN_SHARED_SECRET)` with configurable `TURN_TTL_SECONDS` (clamped between 300s and 86400s).
  - **Option B — Metered Ephemeral TURN API**: Cached server-side for 30 minutes via `utils/cache.js` so `METERED_API_KEY` stays strictly server-side.
  - **Option C — Static Server-Managed TURN**: Served dynamically on authenticated `GET /api/calls/ice-config` (`Cache-Control: no-store`).
  - **Fallback**: Public STUN servers (`stun.l.google.com:19302`, `stun1.l.google.com:19302`, `stun.cloudflare.com:3478`) remain active if no TURN provider is configured yet (`turnConfigured: false`, `turnProvider: 'stun-only'`).
- **Glare & Candidate Queueing**: Tracks `makingOffer` state for polite/impolite SDP collision resolution, queues remote ICE candidates received before `remoteDescription` is set, and deduplicates candidates (`seenCandidatesRef`).
- **In-Call UX (`VideoCallOverlay.js`)**:
  - Real-time network quality meter (`excellent` / `good` / `poor` via `RTCPeerConnection.getStats()`)
  - TURN encryption/relay indicator & DTLS-SRTP badge
  - Front/rear camera switching (`switchCamera` with track `replaceTrack`)
  - Screen sharing (`getDisplayMedia` + automatic camera restore on track end)
  - Audio output selector (`enumerateDevices` + `setSinkId`)
  - Fullscreen & Picture-in-Picture modes
- **Offline / Missed Calls**: When the target has 0 active Socket.IO sessions, `socketHandler.js` creates a `'missed'` `CallRecord`, dispatches an in-app + high-priority FCM/Web Push missed call notification, and notifies the caller.

---

## 4. Capacitor Android & Mobile Considerations

- `mobile-wrapper/android/app/src/main/AndroidManifest.xml` includes:
  - `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `ACCESS_NETWORK_STATE`, `POST_NOTIFICATIONS`, `BLUETOOTH_CONNECT`, `WAKE_LOCK`.
- Capacitor 8 `BridgeWebChromeClient` grants WebView `VIDEO_CAPTURE` & `AUDIO_CAPTURE` permission requests automatically once Android runtime permissions are granted.
- **Known Native Limitation**: Background / killed-app native Android incoming-call full-screen ringtone & lockscreen UI (Android `ConnectionService` / `TelecomManager` / `CallKeep`) is **not** bundled natively in the current Capacitor plugin set. Foreground & open-WebView calls work directly, and killed/offline callees receive a high-priority FCM missed-call push notification to launch back into `/chat`.
