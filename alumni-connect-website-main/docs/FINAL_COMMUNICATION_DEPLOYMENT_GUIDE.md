# Alumnex Connect — Final Communication Deployment & Render Configuration Guide

**Target Branch (once approved for promotion):** `master` (staged from `feature/final-communication-hardening`)  
**Render Architecture:** 3 Backend Web Services + 1 Static Frontend (`alumnex-connect.onrender.com`) + MongoDB Atlas (`SRIMANcluster`) + 3 Local `REDIS_URL` Instances + 1 Shared `SOCKET_REDIS_URL`

---

## 1. Environment Variable Matrix Across All 3 Render Backend Services

**Important Safety Rule:** Preserve each backend service's existing `REDIS_URL`, `MONGODB_URI`, `JWT_SECRET`, `ENCRYPTION_KEY`, and `CLOUDINARY_*` values untouched. Never flush any Redis database.

| Variable | `alumnex-backend-backup` | `alumnex-backend-2` | `alumnex-backend-9y5t` | Notes / Format |
|---|---|---|---|---|
| `REDIS_URL` | **Keep existing** | **Keep existing** | **Keep existing** | Local per-node cache (`events`, `contests`, `jobs`, `turn:twilio:nts:*`) |
| `SOCKET_REDIS_URL` | **Set IDENTICAL URI** | **Set IDENTICAL URI** | **Set IDENTICAL URI** | Bare **read-write** `rediss://default:<pw>@host:6379` (NO `REDIS_URL=` prefix, NO quotes, NOT `_ro` read-only user) |
| `TWILIO_ACCOUNT_SID` | **Set IDENTICAL** | **Set IDENTICAL** | **Set IDENTICAL** | Twilio Account SID starting with **`AC`** |
| `TWILIO_API_KEY` | **Set IDENTICAL** | **Set IDENTICAL** | **Set IDENTICAL** | Twilio Standard API Key SID starting with **`SK`** |
| `TWILIO_API_SECRET` | **Set IDENTICAL** | **Set IDENTICAL** | **Set IDENTICAL** | Twilio API Key Secret (rotate if previously pasted in logs/chat) |
| `TWILIO_TURN_TTL_SECONDS` | `1800` | `1800` | `1800` | Short-lived credential lifetime (seconds) |
| `LIVEKIT_URL` | **Set IDENTICAL** | **Set IDENTICAL** | **Set IDENTICAL** | LiveKit WebSocket URI (`wss://<project>.livekit.cloud`) |
| `LIVEKIT_API_KEY` | **Set IDENTICAL** | **Set IDENTICAL** | **Set IDENTICAL** | LiveKit project API Key |
| `LIVEKIT_API_SECRET` | **Set IDENTICAL** | **Set IDENTICAL** | **Set IDENTICAL** | LiveKit HS256 signing secret |

*(Remove legacy `METERED_DOMAIN` and `METERED_API_KEY` if present on any Render service.)*

---

## 2. Step-by-Step External Service Setup

### A. Shared Coordination Redis (`SOCKET_REDIS_URL`)
1. Provision or choose **one** shared TLS Redis / Upstash database strictly for cross-instance Socket.IO coordination.
2. Ensure the credential uses the **Standard read-write user (`default`)**, not `default_ro`. If an Upstash password ever appeared in terminal/Render logs, click **Reset Password** in Upstash first.
3. Paste ONLY the bare URI (`rediss://default:<password>@<host>:<port>`) into `SOCKET_REDIS_URL` on all 3 Render backends.

### B. Twilio Network Traversal Service (TURN)
1. Log into **Twilio Console** -> **Account** -> **API keys & tokens**.
2. Copy your **Account SID** (must start with **`AC...`**) -> set as `TWILIO_ACCOUNT_SID`.
3. Create (or rotate) a Standard API Key -> copy **SID (`SK...`)** into `TWILIO_API_KEY` and **Secret** into `TWILIO_API_SECRET`.
4. Set `TWILIO_TURN_TTL_SECONDS=1800`. Never bundle Twilio keys in frontend env vars.

### C. LiveKit Cloud SFU (Group Voice & Video Calls)
1. Log into `cloud.livekit.io` -> open project **Settings -> Keys**.
2. Set `LIVEKIT_URL` (`wss://...livekit.cloud`), `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` across all 3 Render backends.

---

## 3. MongoDB Atlas Index Verification Status
- Verified **COMPLETE** on `alumnex-connect` (`SRIMANcluster`):
  - `messages.sender_1_idempotencyKey_1` (`UNIQUE`, `PARTIAL`, `COMPOUND`, `READY`)
  - `chatgroups.inviteCode_1` (`UNIQUE`, `PARTIAL`, `READY`)
- Do **not** drop or recreate these indexes.

---

## 4. Render Deployment Sequence & Health Verification
1. Set the environment variables above across all 3 Render backend services.
2. Approve merge of `feature/final-communication-hardening` into `master` and push (or deploy from `feature/final-communication-hardening` in staging first).
3. If distributing an updated Android APK, run `cd mobile-wrapper && npm run sync` and rebuild Android APK after frontend build completes.
4. Probe `GET /api/health` on **every** backend (`alumnex-backend-backup`, `alumnex-backend-2`, `alumnex-backend-9y5t`):
   - `status === "ok"`
   - `coordinationStatus === "healthy"`
   - `dependencies.coordinationRedis.crossInstanceCoordinated === true`
   - `dependencies.webrtcTurn.provider === "twilio"` & `credentialServiceReady === true` & `status === "healthy"`
   - `dependencies.livekitSfu.configured === true` & `status === "healthy"`
5. Confirm authenticated `GET /api/calls/ice-config` returns `turnProvider: "twilio"` and `turn:` / `turns:` servers with `Cache-Control: no-store`.

---

## 5. Rollback & Troubleshooting
- **Rollback `SOCKET_REDIS_URL`:** Removing `SOCKET_REDIS_URL` reverts coordination to per-instance mode without touching local `REDIS_URL` data (note `/api/health` will report `coordinationStatus: "degraded"` in production).
- **`ERR_INVALID_URL` / `_ro` warnings:** Check `SOCKET_REDIS_URL` starts cleanly with `rediss://default:` without quotes or `REDIS_URL=`.
- **Twilio `configuration_error`:** Confirm `TWILIO_ACCOUNT_SID` begins with `AC` and `TWILIO_API_KEY` begins with `SK`.
- **Twilio `401/403`:** Rotate/re-verify `TWILIO_API_KEY` + `TWILIO_API_SECRET` pairing under that exact `TWILIO_ACCOUNT_SID`.
