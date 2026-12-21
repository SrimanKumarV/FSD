# Alumnex Connect — Final Communication Security Audit

**Branch:** `feature/final-communication-hardening`  
**Audit Date:** 2026-12-21  

---

## 1. Security Controls Verified in Source Code

| Control | Implementation | Verification Status |
|---|---|---|
| **JWT HTTP & Socket.IO Handshake Auth** | `middleware/auth.js` (`protect`) & `socketHandler.js` `io.use(...)` validate `HS256` JWT signatures, reject missing/invalid tokens, verify `user.isActive && !user.isSuspended`, and support `auth:refresh` identity matching. | Verified & unit-tested |
| **Call Participant Signalling Authorization** | `socketHandler.js` validates every `call:answer`, `call:signal`, `call:connected`, and `call:end` against an active MongoDB `CallRecord` (`ringing`/`connecting`/`connected`) owned by both participants; third parties receive `call:error` (`Unauthorized`). | Verified & tested (`finalCommunicationHardening.test.js`) |
| **Rate Limiting (Auth, Calls & Tokens)** | `call:request` (`15` calls/min per user in `socketHandler.js`); `GET /api/calls/ice-config` (`iceConfigLimiter`: `30`/15m `429 RATE_LIMIT_ICE_CONFIG`); `POST /api/calls/sfu-token` (`sfuTokenLimiter`: `20`/15m `429 RATE_LIMIT_SFU_TOKEN`). | Verified & tested (`429` assertions) |
| **Twilio NTS Ephemeral TURN Credentials** | `routes/calls.js` initializes Twilio REST server-side only, caches strictly below `ttl - 60s` (`0` cache if `ttl <= 60`), rejects malformed SIDs (`AC*` required for Account SID), returns `Cache-Control: no-store`, and strips credentials/SIDs from all errors/health responses. Relay-only tests (`?forceRelay=1`) fail closed when TURN is degraded. | Verified & mocked in Jest |
| **LiveKit Group Room Access & Eviction** | `POST /api/calls/sfu-token` and `GET /api/calls/group/:groupId/active` check `ChatGroup.isGroupMember()`, compute `roomAdmin` strictly from `group.isGroupAdmin()`, sign room-scoped 2h tokens server-side, and `DELETE /api/messages/group/:groupId/participants/:memberId` emits `group:removed` + calls LiveKit Twirp `RoomService.RemoveParticipant`. | Verified & tested (`403` + eviction assertions) |
| **Secret Exposure & Safe Logging** | `calls.js`, `validateEnv.js`, `coordinationRedis.js`, `incidentService.js`, and `server.js` redact/omit JWTs, Twilio secrets, LiveKit secrets, Redis passwords, and message plaintexts from health responses, logs, and errors. | Verified (`git grep` + Jest secret assertions) |
| **At-Rest AEAD Encryption & Safe Attachments** | `Message` uses AES-256-GCM (`iv24:authTag32:encryptedHex`) + read-only legacy CBC fallback; Cloudinary Multer `fileFilter` allowlists safe media/document MIME types & extensions (`25 MB` max). | Verified in `messageEncryption.test.js` & `communicationSystem.test.js` |
| **CSP & CORS** | Removed legacy `https://*.metered.ca`; allowlisted 3 Render backend origins + `wss://*.livekit.cloud` across `render.yaml`, `backend/server.js`, and `frontend/public/index.html`. Twilio TURN (`turn:`/`turns:`) needs no browser HTTP CSP wildcard. | Verified |

---

## 2. Operational Secret Hygiene Advisory
- Any Upstash Redis password or Twilio API Secret pasted directly into support logs or chat prompts **must be rotated** via the Upstash / Twilio dashboards before production promotion.
- Store all secrets exclusively in Render Environment Variables (never commit `.env` or secret strings to Git).
