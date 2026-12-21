# Phase 13 — Safe Staging & Production Deployment Checklist

**Branch:** `feature/complete-communication-system`  
**Important Rule:** Verify every check in staging or isolated preview before merging/promoting to production `master`. Do NOT delete or flush any existing Redis database.

---

## 1. Pre-Deployment Code & Security Checks
- [x] Branch is `feature/complete-communication-system` cleanly branched from verified `138812f`.
- [x] Zero `.env` files or raw credentials committed in Git.
- [x] Backend Jest suite passes (`npm test`).
- [x] Frontend Jest suite passes (`CI=true npm test -- --watchAll=false`).
- [x] Frontend ESLint passes (`0` errors, `0` warnings).
- [x] Frontend production build completes cleanly (`npm run build`).
- [x] `git diff --check` reports clean whitespace.

---

## 2. MongoDB Atlas One-Time Index Verification — COMPLETE
- [x] Inspected `messages` and `chatgroups` indexes on MongoDB Atlas database `alumnex-connect` (`SRIMANcluster`).
- [x] Verified both indexes already exist, are **READY**, and match the Mongoose schemas (`partialFilterExpression: { <field>: { $type: 'string' } }`, `unique: true` — no drop/recreate required):
  - `messages.sender_1_idempotencyKey_1` (`UNIQUE`, `PARTIAL`, `COMPOUND`, `READY`) matching `backend/models/Message.js`
  - `chatgroups.inviteCode_1` (`UNIQUE`, `PARTIAL`, `READY`) matching `backend/models/ChatGroup.js`

---

## 3. External Infrastructure Provisioning (Manual Steps)
- [ ] **Shared Coordination Redis (`SOCKET_REDIS_URL`):** Created / selected shared Redis instance without altering existing 3 per-node `REDIS_URL` databases.
- [ ] **Twilio NTS TURN:** Created Twilio API Key (`SK*`) + Account SID (`AC*`) and obtained `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, and `TWILIO_API_SECRET`.
- [ ] **LiveKit Cloud SFU:** Created LiveKit Cloud project and obtained `LIVEKIT_URL` + `LIVEKIT_API_KEY` + `LIVEKIT_API_SECRET`.
- [ ] Configured identical `SOCKET_REDIS_URL`, `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_TURN_TTL_SECONDS`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` across all 3 Render backend services (`alumnex-backend-backup`, `alumnex-backend-2`, `alumnex-backend-9y5t`).
- [ ] Verified existing `REDIS_URL` variables remain preserved and untouched on all 3 services.

---

## 4. Post-Deploy Endpoint & Real-Device Acceptance Verification
- [ ] `GET /api/health` on all 3 backends returns `dependencies.coordinationRedis.crossInstanceCoordinated: true`, `status: "healthy"`, `socketioAdapter.connected: true`, `webrtcTurn.provider: "twilio"`, `webrtcTurn.credentialServiceReady: true`, `webrtcTurn.status: "healthy"`, `livekitSfu.status: "healthy"`.
- [ ] `GET /api/calls/ice-config` rejects unauthenticated (`401`), enforces `iceConfigLimiter` (`429`), and returns `turnProvider: "twilio"` servers (`turn:`/`turns:`) with `Cache-Control: no-store` when authenticated.
- [ ] Two users pinned to different Render backends exchange DMs, presence, group broadcasts, and incoming call rings cleanly.
- [ ] 1:1 Voice & Video calls succeed on same Wi-Fi, Wi-Fi <-> Mobile Data, Mobile <-> Mobile, and `?forceRelay=1` (confirming `RELAY` badge in HUD).
- [ ] Android Capacitor APK tested for `CAMERA`/`RECORD_AUDIO` permissions, voice-note recording, open-app incoming call ring, and audio playback.
- [ ] 3-participant LiveKit SFU group call verified with real audio/video tiles, mute/cam/screen-share toggles, and clean room exit.
