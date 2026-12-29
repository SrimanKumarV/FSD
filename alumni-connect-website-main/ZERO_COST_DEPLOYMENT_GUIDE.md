# Alumnex Connect — Zero-Cost Deployment Guide (Phase 8)

> **Date:** 2026-12-29
> **Branch:** `feat/zero-budget-architecture`
> **Target:** \$0/month infrastructure using Render Free + MongoDB Atlas M0 + single free RESP Redis + Cloudflare Free (optional custom domain)
> **Safety:** Never modify production env vars, DNS, or live services without explicit approval.

---

## 1. Zero-Cost Service Footprint

| Service | Tier | Budget | Role |
|---|---|---:|---|
| Frontend (`alumnex-connect`) | Render Static Site (`render.yaml`) | \$0 | Serves CRA production build with CSP & security headers |
| Canonical Backend (`alumnex-backend-backup`) | Render Free Web Service (`512 MB` RAM) | \$0 | Express API + Socket.IO + cron locks (fits inside **750 workspace hrs/mo** when kept to **1** active backend) |
| Standby Backends (`-2`, `-9y5t`) | Keep deployed but un-pinged / idle (rollback) | \$0 | Cold rollback safety — do **not** keep all 3 always-awake (3 × 730 = **2,190 hrs/mo** exceeds Render's 750-hr free quota) |
| Database | MongoDB Atlas M0 | \$0 | Single database, `maxPoolSize: 10`, `minPoolSize: 0`, TTL indexes on ephemeral collections |
| Cache / Coordination | 1 free RESP-compatible Redis (`REDIS_URL`) | \$0 | Hot read-through cache + cron locks (`SINGLE_INSTANCE_MODE=true` avoids 2 extra pub/sub sockets) |
| Media & Video | Cloudinary Free + LiveKit Cloud Free | \$0 | CDN image transforms (`f_auto,q_auto`) + SFU group calls |
| Edge / DNS (optional) | Cloudflare Free | \$0 | DNS, TLS, static asset caching, basic DDoS/WAF protection |

---

## 2. Cloudflare Free Rules (Only When Using a Custom Domain)

If you place a custom domain in front of Alumnex Connect:

1. **DO use Cloudflare Free for:**
   - DNS resolution + Universal SSL (Full Strict).
   - Edge caching of immutable CRA hashed assets (`/static/js/*.js`, `/static/css/*.css`, `/static/media/*`).
   - Basic Bot Fight Mode / DDoS mitigation & rate limiting on abusive login bursts.
2. **DO NOT:**
   - **Never cache authenticated API responses** (`/api/*`). Add an explicit Cache Rule: `URI Path starts with /api/` → **Bypass cache**.
   - **Never add an unnecessary API proxy or Cloudflare Worker WebSocket gateway** in front of Render/Socket.IO. It adds latency, breaks WebSocket stickiness assumptions, and burns Worker free-tier request quotas.
   - **Never cache `index.html` aggressively** (`Cache-Control: no-cache` ensures users always receive updated hashed bundle URLs after deploys).

---

## 3. Render Static Site & Security Headers (`render.yaml`)

Preserve all existing security controls in `render.yaml`:
- `Content-Security-Policy` (includes `*.livekit.cloud`, `wss://*.livekit.cloud`, `https://res.cloudinary.com`, Google OAuth origins, and all 3 Render backend origins for failover).
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(self), microphone=(self), geolocation=()`
- SPA rewrite: `/*` → `/index.html`.

**Build command flags** (prevent OOM on constrained runners):
```bash
GENERATE_SOURCEMAP=false DISABLE_ESLINT_PLUGIN=true NODE_OPTIONS=--max_old_space_size=4096 npm run build
```

---

## 4. Canonical Backend Environment Checklist (Names Only — Never Commit Values)

Verify the following variable **names** are configured on `alumnex-backend-backup`:
- Core: `NODE_ENV=production`, `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`
- Single-instance zero-budget flag: `SINGLE_INSTANCE_MODE=true`
- Redis: `REDIS_URL` (read-write RESP endpoint; leave `SOCKET_REDIS_URL` unset while strictly single-instance, or set equal to `REDIS_URL` to reuse the client socket)
- Pool tuning (defaults already conservative): `MONGO_MAX_POOL_SIZE=10`, `MONGO_MIN_POOL_SIZE=0`, `MONGO_MAX_IDLE_TIME_MS=60000`
- Integrations: Cloudinary, Google/GitHub OAuth, Brevo/Mailer, VAPID Web Push, Firebase Admin FCM, Twilio NTS / LiveKit

**Post-deploy check (read-only, single request):**
```text
GET https://alumnex-backend-backup.onrender.com/api/health?fresh=true
```
Confirm `200 OK`, MongoDB `connected`, and Redis status healthy.

---

## 5. Frontend Performance Checklist

Already verified in the repository:
- Route-level code splitting via `React.lazy` + `Suspense` (`frontend/src/App.js`).
- React Query v3 tuned (`staleTime: 2h`, `cacheTime: 3h`, `refetchOnWindowFocus: false`) to minimize repeat API hits on cold-starting Render Free backends.
- Production gzipped bundle size (verified in earlier build): `main.b55435b6.js` **`220.76 kB`**, `main.c91845a3.css` **`44.02 kB`**.
- Duplicate connect-time `get:users:online` emit removed (Phase 3, `1c6cf62`).
- Use Cloudinary transforms (`f_auto,q_auto`) for user-uploaded images instead of serving raw originals.
- Keep `KNOWN_PRODUCTION_BACKENDS` in `frontend/src/utils/api.js` ordered with canonical `alumnex-backend-backup` first (index `0`).
