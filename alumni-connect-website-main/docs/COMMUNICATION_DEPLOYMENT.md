# Alumnex Connect — Communication Deployment & Operations Guide

**Branch:** `feature/complete-communication-system`  
**Target Environments:** Render Web Services (Primary + Backup backends + Static Frontend), MongoDB Atlas, Redis, Cloudinary, Capacitor Android APK.

---

## 1. Critical Production Topology Requirements

### 1.1 Mandatory Shared Redis (`REDIS_URL`) Across All Backend Instances
`frontend/src/utils/api.js` rotates/fails over requests across 3 Render backend origins:
- `https://alumnex-backend-backup.onrender.com`
- `https://alumnex-backend-2.onrender.com`
- `https://alumnex-backend-9y5t.onrender.com`

If `REDIS_URL` is **not set**, `backend/utils/cache.js` falls back to an in-memory noop mock and `backend/server.js` runs Socket.IO without cross-node `@socket.io/redis-adapter`. In that split state:
- Users connected to Backend 1 cannot receive `message:received`, `typing:start`, or `call:incoming` from users on Backend 2.
- **Action Required:** Attach the exact same **Redis** instance (`REDIS_URL`) to all backend instances on Render before multi-instance traffic is served.

---

## 2. Environment Variables Checklist

All variables below are documented in `backend/env.example`:

### Required / Core Backend Secrets
| Variable | Purpose | Production Policy |
|---|---|---|
| `MONGODB_URI` | MongoDB Atlas cluster | Mandatory |
| `JWT_SECRET` | Auth & Socket.IO JWT (`HS256`) | Mandatory |
| `ENCRYPTION_KEY` | AES-256-GCM at-rest chat encryption (64 hex chars / passphrase) | Mandatory (`validateEnv.js` aborts boot if missing) |
| `LEGACY_ENCRYPTION_KEYS` | Comma-separated rotated older keys | Recommended if keys were rotated |
| `REDIS_URL` | Shared Redis for Socket.IO Adapter, presence (`active_users`), and Metered TURN cache | **Mandatory** for multi-instance Render |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Voice notes (`alumnex_voice_notes`), images, videos, docs | Recommended (media & voice notes) |
| `FIREBASE_SERVICE_ACCOUNT` (or path) | High-priority offline message & missed-call push notifications | Required for mobile notifications |

### WebRTC NAT Traversal (TURN) — Choose Option A, B, or C
| Option | Required Env Vars | Security Notes |
|---|---|---|
| **A. Coturn HMAC (Recommended Self-Hosted)** | `TURN_URLS`, `TURN_SHARED_SECRET`, optional `TURN_TTL_SECONDS` (default `3600`) | Mints time-limited per-user HMAC-SHA1 credentials on `GET /api/calls/ice-config`; `TURN_SHARED_SECRET` never leaves server |
| **B. Metered Managed TURN** | `METERED_DOMAIN`, `METERED_API_KEY` | Fetched server-side and cached 30 min in Redis; API key stays hidden |
| **C. Static Managed TURN** | `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Delivered only over authenticated `Cache-Control: no-store` endpoint |
| *Unconfigured* | None | Falls back to Google/Cloudflare public STUN (`turnConfigured: false`); symmetrical corporate NAT / mobile carrier calls may fail without TURN |

### Group Calling SFU (LiveKit)
| Variable | Purpose | Behavior if Unset |
|---|---|---|
| `LIVEKIT_URL` | WebSocket URL (e.g. `wss://your-app.livekit.cloud`) | `POST /api/calls/sfu-token` fails closed (`HTTP 503` `{ configured: false }`) |
| `LIVEKIT_API_KEY` | LiveKit project API key (`iss`) | Same |
| `LIVEKIT_API_SECRET` | LiveKit HS256 token signing secret | Same |

---

## 3. CORS, CSP & MongoDB Index Operations

### Content Security Policy (`render.yaml`, `frontend/public/index.html`, `backend/server.js`)
Updated `connect-src` includes:
- All 3 Render backends (`https://` and `wss://`)
- `https://*.metered.ca` (Managed TURN)
- `https://*.livekit.cloud` and `wss://*.livekit.cloud` (Group Call SFU)
- `https://res.cloudinary.com` and `https://*.firebaseio.com`

### MongoDB Partial Index Note (Existing Production Database)
We upgraded `Message`'s compound index `{ sender: 1, idempotencyKey: 1 }` and `ChatGroup`'s `{ inviteCode: 1 }` to use `partialFilterExpression: { <field>: { $type: 'string' } }` instead of `sparse: true` (because compound `sparse: true` indexes `{ sender, idempotencyKey: null }` and triggers `E11000` on subsequent messages without `idempotencyKey`).
If either index already exists on production MongoDB from a prior deploy, run once in Mongo shell / maintenance script before enabling traffic:
```js
db.messages.dropIndex("sender_1_idempotencyKey_1");
db.chatgroups.dropIndex("inviteCode_1");
```
Mongoose will recreate the updated `partialFilterExpression` indexes cleanly on next boot.

---

## 4. External Infra Cost & SLA Summary

| Component | Free Tier / Dev | Estimated Production Budget | Notes |
|---|---|---|---|
| **Render + Redis + MongoDB Atlas** | Existing deployment | Existing Render/Redis tier | Shared Redis is essential for Socket.IO sync |
| **Coturn VPS / Metered TURN** | Metered free quota (~20–50 GB/mo free tier; Coturn on \$6/mo VPS) | ~\$6–\$29/mo depending on relayed video bitrate | Only symmetric-NAT/blocked-UDP traffic consumes TURN relay bandwidth (~15–25% of calls) |
| **LiveKit SFU (Group Calls)** | LiveKit Cloud Build free tier | Pay-as-you-go participant minutes or ~\$12–\$24/mo self-hosted VPS | Only incurred when users launch Group SFU calls |
| **Cloudinary** | Existing free/tier plan | Existing plan | Audio voice notes upload cleanly via `alumnex_voice_notes` |

---

## 5. System Health Visibility (`/admin` System Health)
`backend/services/incidentService.js` (`getIntegrationHealth()`) now explicitly reports `webrtcTurn` (`WebRTC TURN NAT Traversal Relay`) and `livekitSfu` (`LiveKit Group Call SFU`) alongside `mongoDb`, `redis`, `cloudinary`, `firebaseFcm`, and `webPush` so administrators can verify relay & SFU readiness directly from the Admin Portal.
