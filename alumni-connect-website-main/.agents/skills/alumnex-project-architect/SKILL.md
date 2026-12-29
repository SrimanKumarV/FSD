---
name: alumnex-project-architect
description: >-
  Architectural guide for Alumnex Connect covering the monorepo layout, React 18
  + React Router v7 frontend, Express SOA backend, 3-instance Render failover
  cluster, render.yaml, LiveKit SFU, Capacitor 8.7 Android wrapper, MongoDB
  Atlas, Redis Cloud, and CI/CD pipelines. Use before planning cross-cutting
  changes, adding modules, or refactoring.
---

# Alumnex Connect Project Architect

Understand the actual repository structure (`82e782e`) before proposing or implementing architectural changes. Do not assume technologies exist unless verified in `package.json` or source files.

## Verified Repository Topology

- `frontend/` — React 18.2 (`react-scripts` 5.0.1 / Webpack; `vite` removed), Tailwind CSS 3.3.2 (5 studio themes, Stitch tokens), React Router v7 (`^7.18.7`), React Query v3, Framer Motion, Recharts `^3.11.3`, `lucide-react`, `socket.io-client` `^4.8.4`, `livekit-client` `^2.26.3`, `axios` `^1.22.0`.
- `backend/` — Express `^4.22.3` SOA (`server.js`), **25 route modules**, **14 services**, **37 Mongoose `^9.13.4` models**, `config/db.js`, `config/validateEnv.js`, `middleware/dbReady.js`, `middleware/rateLimiters.js`, Socket.IO `^4.8.4` + `@socket.io/redis-adapter`, Redis `^6.4.0` (`utils/cache.js` + `utils/coordinationRedis.js`), Cloudinary `^2.11.0`, Firebase Admin `^14.6.0`, Twilio `^6.4.1`, `otpauth` + `qrcode`, `web-push`, `node-cron`.
- `mobile-wrapper/` — Capacitor `^8.7.1` Android wrapper (`com.alumnex.connect`), synced via `build-and-sync.js`.
- `render.yaml` — Static frontend deployment config, CSP headers (including `*.livekit.cloud`), and SPA rewrite rules.
- `scripts/` — Operational monitors (`health_monitor.js`, `advanced_monitor.js`, `verify-cloud-env.js`).
- `.github/workflows/` — `test.yml`, `build-apk.yml`, `production-monitor.yml`.

## Multi-Backend Production Cluster

`frontend/src/utils/api.js` maintains dynamic failover across three Render backends:
1. `https://alumnex-backend-backup.onrender.com/api`
2. `https://alumnex-backend-2.onrender.com/api`
3. `https://alumnex-backend-9y5t.onrender.com/api`

Preserve this failover contract whenever modifying API clients, CORS origins, `render.yaml` CSP `connect-src`, OAuth redirect URIs, or `/api/health` (which caches dependency probes to avoid Redis ping storms).

## Layering & Safe Change Workflow

1. **Trace end-to-end** before changing a contract:
   - Frontend: `src/pages/` → `src/components/` → `src/contexts/` / `src/hooks/` → `src/utils/api.js`
   - Backend: `routes/` → `middleware/` (`auth.js`, `csrf.js`, `dbReady.js`, `rateLimiters.js`, `correlation.js`, `errorHandler.js`) → `services/` → `models/`
2. **Keep business logic in `backend/services/`** (14 services including `authService.js`, `mfaService.js`, `fleetMonitorService.js`, `jobService.js`, `mentorshipService.js`, `activityService.js`, `calendarSyncService.js`, `notificationDispatcher.js`).
3. **Never modify** production configs, `.env*` files, or Firebase credentials.
4. **Verify after architectural changes**: Run `npm test` in `backend/` and `npm run build` in `frontend/` when authorized.
