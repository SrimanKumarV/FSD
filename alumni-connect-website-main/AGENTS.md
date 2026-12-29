# Alumnex Connect — Workspace Engineering Instructions

These instructions apply across `alumni-connect-website-main/` (synced to `origin/master` commit `82e782e`). Always ground changes in actual repository files rather than assumptions from older docs.

## Verified Architecture Snapshot (`82e782e`)

- **Frontend (`frontend/`)**: React 18.2, `react-scripts` 5.0.1 (Webpack CRA; `vite` removed), Tailwind CSS 3.3.2 (`darkMode: 'class'`, 5 studio themes, Stitch design tokens), **React Router v7** (`^7.18.7`), React Query v3, Framer Motion, Recharts `^3.11.3`, `socket.io-client` `^4.8.4`, **`livekit-client` `^2.26.3`**, `axios` `^1.22.0`. Build flags include `GENERATE_SOURCEMAP=false DISABLE_ESLINT_PLUGIN=true`.
- **Backend (`backend/`)**: Node.js / Express `^4.22.3` SOA (`server.js`), **25 route modules**, **14 services**, **37 Mongoose `^9.13.4` models**, `config/db.js`, `config/validateEnv.js`, `middleware/dbReady.js` (HTTP 503 fast-fail), `middleware/rateLimiters.js`, Socket.IO `^4.8.4` + `@socket.io/redis-adapter`, Redis `^6.4.0` (`utils/cache.js` + `utils/coordinationRedis.js` for `SOCKET_REDIS_URL`), Cloudinary `^2.11.0`, Multer `^2.5.0`, Firebase Admin `^14.6.0`, `web-push`, `node-cron`, Nodemailer `^10.6.6`, Twilio `^6.4.1`, `otpauth` + `qrcode` (RFC 6238 TOTP MFA).
- **Production Cluster & Infra**: Three Render backends in `frontend/src/utils/api.js` (`alumnex-backend-backup`, `alumnex-backend-2`, `alumnex-backend-9y5t`), static site CSP/headers in `render.yaml` (including `*.livekit.cloud`), health probe caching in `/api/health`, and `scripts/verify-cloud-env.js`.
- **Calling / WebRTC / SFU**: Native `RTCPeerConnection` + Twilio NTS TURN / Coturn for 1:1 calling (`CallContext.js`, `routes/calls.js`, `CallRecord.js`) **plus** `livekit-client` SFU for group/incoming calls.
- **Mobile (`mobile-wrapper/`)**: Capacitor `^8.7.1` Android wrapper (`com.alumnex.connect`) with FCM push notifications (README still mentions Capacitor 6).
- **Testing & CI**: Backend Jest (`node --experimental-vm-modules ./node_modules/jest/bin/jest.js --runInBand --forceExit`, `backend/jest.config.js`, 30 test files); Frontend CRA/Jest + React Testing Library; Playwright (`frontend/e2e/playwright.config.js`); Cypress `^15.20.1`; GitHub Actions (`.github/workflows/test.yml`, `build-apk.yml`, `production-monitor.yml`).

## Non-Negotiable Rules

1. **Secrets Protection**: Never read, print, commit, or expose `.env*`, `*-firebase-adminsdk-*.json`, `google-services.json`, `service-account*.json`, JWTs, OAuth secrets, Cloudinary secrets, Twilio/LiveKit secrets, or LLM API keys. Never place server secrets in `REACT_APP_*`.
2. **Production Safety**: Never connect to production MongoDB Atlas or Redis Cloud automatically, never modify production configs/env vars, never deploy automatically, and never run load/stress tests against production.
3. **Preserve Controls & Behavior**: Do not weaken Helmet, CSP (`render.yaml`), CORS, double-submit CSRF, `express-mongo-sanitize`, HPP, `rateLimiters.js`, `dbReady.js`, `ssrfValidator.js`, `escapeRegex.js`, `safePath.js`, MFA TOTP flows, or RBAC middleware. Do not break dual cookie/Bearer auth or 3-backend failover in `frontend/src/utils/api.js`.
4. **Minimal & Targeted Changes**: Avoid repository-wide reformatting, unnecessary dependency bloat, or modifying unrelated files. Respect existing Git changes.
5. **Resource Efficiency**: Avoid N+1 or unbounded DB queries, process-local locks in place of Redis/coordination Redis locks, duplicate Socket.IO listeners, media track leaks, health probe storms, and uncached external API scrapes.

## Specialized Project Skills (`.agents/skills/`)

Activate the relevant skill before working in its domain:
- Architecture & topology: `alumnex-project-architect`
- UI/UX, Tailwind, themes, Stitch tokens, a11y: `alumnex-ui-ux-engineering`, `frontend-design`
- Full-stack REST / React / Express / Mongoose: `mern-fullstack-engineering`
- Auth, JWT, MFA TOTP, OAuth, CSRF, RBAC: `authentication-oauth-security`
- MongoDB Atlas & Mongoose 9 queries/indexes: `mongodb-atlas-database-optimization`
- Redis Cloud, `SOCKET_REDIS_URL`, locks, cluster coordination: `redis-distributed-systems`
- Socket.IO events & multi-device presence: `socketio-realtime-engineering`
- WebRTC, Twilio NTS TURN & LiveKit SFU calling: `webrtc-livekit-communications`
- Cloudinary & Multer 2 uploads: `cloudinary-file-storage-engineering`
- Groq/Gemini AI failover & 18-point resume analyzer: `ai-integration-engineering`
- DevPulse, Activity Hub, Resume Analyzer: `devpulse-analytics-career-tools`
- Capacitor 8.7 Android & FCM push: `android-capacitor-engineering`
- CPU/RAM/DB/Redis/bundle optimization: `application-performance-engineering`
- OWASP, SSRF, CSP, MFA & security reviews: `application-security-auditing`
- Jest, Playwright, Cypress, CI/CD, releases: `release-qa-devops-engineering`
