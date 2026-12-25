# Alumnex Connect — Communication Production Failure Audit

**Date:** 2026-12-25  
**Scope:** Socket.IO, Redis coordination (`SOCKET_REDIS_URL`), presence, 1:1 WebRTC calling, TURN/STUN, LiveKit group calls, Android Capacitor bridge (`MainActivity.java`), and System Health communication diagnostics.  
**Branch:** `fix/realtime-presence-calling` (branched from `master` at `8cfbc03`)  
**Mode:** Read-only audit conducted prior to modifying any communication source files.

---

## Executive Summary

The existing architecture is fundamentally sound and does **not** need replacement:
- **Socket.IO** with `@socket.io/redis-adapter` coordinates real-time events across the 3 Render backend instances when `SOCKET_REDIS_URL` is configured with read/write credentials.
- **Direct WebRTC (1:1 calls)** handles peer-to-peer voice/video with ephemeral TURN credential fetching (`/api/calls/ice-config` supporting Coturn HMAC-SHA1 and Twilio NTS).
- **LiveKit SFU (group calls)** mints server-side access tokens and supports participant revocation.

However, the audit identified **14 concrete defects** across presence synchronization, Redis recovery, call signaling state transitions, WebRTC lifecycle/autoplay, Socket.IO failover churn, LiveKit audio playback unlock, and the Android Capacitor audio bridge that directly explain the reported production failures (active users showing offline, ghost presence, missed/failed call initiation, silent calls, and audio routing issues).

---

## Findings Matrix

| # | Layer | Severity | Finding | Evidence |
|---|-------|----------|---------|----------|
| 1 | Presence / Signaling | **HIGH** | Client emits `user:heartbeat` every 45s while visible, but the backend has **zero** `user:heartbeat` listeners — heartbeats are silently dropped. | `frontend/src/contexts/SocketContext.js:315-319`; `rg user:heartbeat backend/` (0 matches) |
| 2 | Redis Coordination / Presence | **HIGH** | `LEGACY_PRESENCE_HASH` (`active_users`) entries are written **without** `expiresAtMs`, and `getActiveUsers()` falls back to it whenever `INSTANCE_PRESENCE_HASH` is empty — reviving ghost users after server crashes/restarts. | `backend/utils/coordinationRedis.js:457,650-658` |
| 3 | Redis Coordination | **HIGH** | On Redis `ready` / reconnect, `localSessions` are **not** immediately flushed back to `INSTANCE_PRESENCE_HASH`. Users who connected during a transient Redis outage remain invisible to the other 2 Render instances until the next periodic interval. | `backend/utils/coordinationRedis.js:134-141,390-417` |
| 4 | Presence / Signaling | **HIGH** | `broadcastPresenceUpdate()` defaults to `'online'` when `forcedStatus` and `getUserPresence()` are both `null` — broadcasting offline users as `'online'`. | `backend/socket/socketHandler.js:247-263` |
| 5 | Presence / Signaling | **HIGH** | `call:end` unconditionally forces `'online'` for both caller and callee (`broadcastPresenceUpdate(userId, 'online')` and `updateSessionAvailability(targetId, null, 'online')`), clobbering `'away'` and offline states across devices. | `backend/socket/socketHandler.js:1187-1190` |
| 6 | Frontend / Socket Client | **HIGH** | `SocketContext` triggers aggressive multi-backend failover (`triggerFailover`) on **any** `connect_error` (including brief network blips), mutating `newSocket.io.uri` and bouncing clients across the 3 Render instances — amplifying cross-instance split-brain. Also lacks an explicit `'reconnecting'` connection state. | `frontend/src/contexts/SocketContext.js:159-214` |
| 7 | Signaling / Call Lifecycle | **MEDIUM-HIGH** | `call:request` checks `calleeBusy` but **never** checks `callerBusy`, allowing a caller to place multiple simultaneous outgoing calls if UI state desyncs. | `backend/socket/socketHandler.js:921-950` |
| 8 | Signaling / Call Lifecycle | **HIGH** | Stale `ringing` calls are only expired lazily on the next `call:request` — no proactive server-side ringing timeout emits `call:ended` (`reason: 'missed'`) to both participants. | `backend/socket/socketHandler.js:906-909,975` |
| 9 | Signaling / Call Lifecycle | **HIGH** | `call:answer` does not verify `ringExpiresAt > Date.now()` and uses non-atomic read-then-save, allowing expired or concurrent double-accept races across Render instances. | `backend/socket/socketHandler.js:1061-1068` |
| 10 | Signaling / Call Lifecycle | **MEDIUM-HIGH** | `call:connected` does not enforce a valid state transition (can flip `ended`/`missed`/`rejected` back to `connected`), and `call:end` uses non-atomic read-then-save (can emit duplicate `call:ended` and call logs on simultaneous hangup). | `backend/socket/socketHandler.js:1083-1101,1133-1186` |
| 11 | WebRTC / Audio & Video | **HIGH** | `CallContext` omits `pc.onconnectionstatechange` (missing DTLS failures on modern Chromium/Android/Safari), omits stale-`callId` guards after `await fetchDynamicIceServers()` in `handleAnswered`/`handleSignal`, lacks detailed mic error classification (`NotAllowedError`, `NotFoundError`, `NotReadableError`), and always passes `speakerOn = true` to `AlumnexAndroidCall.setInCall(...)` even for voice calls. | `frontend/src/contexts/CallContext.js:217,367,489-504,550-563,735` |
| 12 | WebRTC / Audio Playback | **HIGH** | `VideoCallOverlay` only logs `console.warn` when remote `<audio>`/`<video>` `play()` is blocked by browser/WebView autoplay policy — providing **no** user-facing unlock control, and does not re-apply `selectedAudioOutputId` when `remoteStream` attaches asynchronously. | `frontend/src/components/chat/VideoCallOverlay.js:82-108,372-379` |
| 13 | LiveKit Group Calls | **MEDIUM** | `LiveKitGroupCallModal` does not listen to `RoomEvent.AudioPlaybackStatusChanged` or provide a `room.startAudio()` unlock button when mobile browsers/WebViews block remote group audio playback. | `frontend/src/components/chat/LiveKitGroupCallModal.js:136-198` |
| 14 | Android Permissions & Audio | **HIGH** | `MainActivity.onStart()` registers the `AlumnexAndroidCall` JS interface on **every** foreground resume instead of once. It sets `MODE_IN_COMMUNICATION` and `setSpeakerphoneOn` (deprecated on API 31+) **without** `requestAudioFocus`/`abandonAudioFocusRequest`, and exposes no JS methods to inspect or re-request `RECORD_AUDIO`/`CAMERA` runtime permissions. | `mobile-wrapper/android/app/src/main/java/com/alumnex/connect/MainActivity.java:29-89` |

---

## Additional Deployment & Configuration Observations

- **Three Render Backend Instances:** All three Render instances (`alumnex-backend-backup.onrender.com`, `alumnex-backend-2.onrender.com`, `alumnex-backend-9y5t.onrender.com`) must share the exact same read/write `SOCKET_REDIS_URL` (Upstash/Redis with ACL permitting `HSET`, `HDEL`, `HGETALL`, `SET`, `GET`, `EVAL`, `PUBLISH`, `SUBSCRIBE`). Read-only (`NOPERM`) tokens are detected and reported honestly by `coordinationRedis.js`.
- **TURN Relay Credentials:** `backend/routes/calls.js` properly supports short-lived ephemeral Coturn HMAC-SHA1 (`TURN_SHARED_SECRET` + `TURN_URLS`) and Twilio NTS (`TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`) credentials without exposing long-lived secrets to clients. Production NAT traversal still requires valid live TURN credentials configured on all 3 Render instances.
- **Diagnostics Telemetry:** `POST /api/calls/telemetry` (`backend/routes/calls.js:797-825`) currently accepts 5 event types (`turn_allocation_failed`, `ice_connection_failed`, `livekit_connection_failed`, `call_setup_measured`, `media_upload_failed`). Extending it with non-PII audio/media events (`audio_autoplay_blocked`, `microphone_permission_denied`, `remote_audio_missing`, `call_connection_failed`) improves production visibility without exposing call content or credentials.
- **Environment Limitation (Cloud VM):** No live MongoDB Atlas, shared Redis, Twilio NTS, LiveKit SFU, or physical Android devices exist in this VM. Automated unit/integration tests use `mongodb-memory-server` and a shared multi-node in-memory Redis pub/sub broker; final live-network and two-device verification must be run after deployment with production credentials.

---

## Phased Repair Plan

1. **Phase A — Presence & Redis Coordination:** Fix `LEGACY_PRESENCE_HASH` TTL/expiry enforcement, add `flushLocalSessionsToRedis()` on Redis `ready`, add `heartbeatSession()` + `restoreAvailabilityFromCall()`, wire `socket.on('user:heartbeat')`, fix `broadcastPresenceUpdate` offline default and `call:end` presence restoration, and soften `SocketContext` failover churn + expose `'reconnecting'` state.
2. **Phase B — Call Signaling State Machine:** Add `callerBusy` check, proactive server-side ringing timeout (`missed`), atomic `call:answer` with `ringExpiresAt` check, strict `call:connected` state guard, atomic `call:end` preventing duplicate termination/logs, and richer telemetry events in `backend/routes/calls.js`.
3. **Phase C — WebRTC Media, Audio Playback & LiveKit:** Add `pc.onconnectionstatechange`, stale-call guards after async ICE config fetch, explicit mic error diagnostics, `toggleSpeaker()` wired to Android bridge, autoplay-blocked audio unlock UI & output device re-application in `VideoCallOverlay`, and `room.startAudio()` unlock handling in `LiveKitGroupCallModal`.
4. **Phase D — Android Capacitor Bridge:** Single JS interface registration in `MainActivity.java`, `AudioFocusRequest` (API 26+) / abandon on release, `setCommunicationDevice` (API 31+) with fallback, and `hasAudioPermission()` / `hasCameraPermission()` / `requestCallPermissions()` bridge methods.
5. **Phase E — Automated Verification:** Add `backend/tests/realtimePresenceAndCallingRepair.test.js`, run targeted + full backend Jest suites, relevant frontend tests, and frontend production build.
