---
name: webrtc-livekit-communications
description: >-
  WebRTC, Twilio NTS TURN relay, and LiveKit SFU calling engineering guidelines
  for Alumnex Connect covering CallContext.js, livekit-client, routes/calls.js,
  CallRecord.js, ICE/TURN diagnostics, media cleanup, and reconnection. Use
  when working on voice, video, or group calling.
---

# WebRTC & LiveKit Communications

Alumnex Connect combines **native `RTCPeerConnection` + Twilio NTS TURN (or Coturn)** for 1:1 calling with **LiveKit SFU (`livekit-client: ^2.26.3`)** for group/incoming calls.

## Verified Calling Stack (`82e782e`)

- **Frontend**: `frontend/src/contexts/CallContext.js`, `livekit-client: ^2.26.3`, tests in `CallContextRelay.test.js` and `SocketPresence.test.js`.
- **Backend**: `backend/routes/calls.js` (`/api/calls`, exposes `getWebRtcReadiness()` reported in `/api/health`), `backend/models/CallRecord.js`, `twilio: ^6.4.1` (Twilio Network Traversal Service for ephemeral TURN credentials), Socket.IO signaling (`socketHandler.js`).
- **CSP (`render.yaml`)**: Permits `https://*.livekit.cloud` and `wss://*.livekit.cloud` in `connect-src`.
- **Env Vars (names only)**: `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TURN_SHARED_SECRET`, `TURN_URLS`, `TURN_URL`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.

## Engineering Rules

1. **Zero media/track leaks**: Always stop every local track (`track.stop()`), clear `srcObject`, close `RTCPeerConnection` / disconnect LiveKit `Room`, pause/reset ringtone audio, and flush pending ICE candidates on hangup and unmount.
2. **Audio/video element safety**: Never suspend remote `<audio>`/`<video>` playback with `display: none`; bind `e.streams[0]` reliably and surface real ICE connection state.
3. **Never hardcode TURN/LiveKit secrets**: Issue short-lived TURN credentials (Twilio NTS) and LiveKit room tokens exclusively from `backend/routes/calls.js`.
4. **Fail-closed relay & collision handling**: Preserve relay enforcement diagnostics, ICE collision handling, and `busy` rejection when calls overlap.
5. **Cross-instance signaling**: Always route call signaling through Socket.IO rooms backed by `coordinationRedis` (`SOCKET_REDIS_URL`) so callers on different Render instances connect cleanly.
6. **Preserve existing Android/mobile audio & wake behavior** and handle permission denials gracefully.
