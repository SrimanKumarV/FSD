---
name: mern-fullstack-engineering
description: >-
  Full-stack MERN development conventions for Alumnex Connect using React 18,
  React Router v7, React Query v3, Axios failover client, Express 4, Mongoose 9,
  dbReady 503 guards, and service-layer architecture. Use when building or
  debugging features spanning frontend pages, REST APIs, and Mongoose models.
---

# MERN Full-Stack Engineering

Maintain strict contract compatibility between `frontend/` and `backend/`.

## Backend Conventions (`backend/`)

- **Express App**: Wired in `server.js` with `config/validateEnv.js`, `config/db.js`, `helmet`, `compression`, `morgan`, `cors`, `correlation`, `middleware/rateLimiters.js`, `cookie-parser`, `csrf`, `express-mongo-sanitize`, `hpp`, and `middleware/dbReady.js` (HTTP 503 fast-fail when MongoDB is unavailable).
- **Route Registration**: 25 modular routers under `backend/routes/` (including `calls.js` and `mfa.js`) mounted under `/api/*`. Keep handlers thin—validate inputs (`express-validator`), delegate business rules to `backend/services/` (14 services), and route errors through `middleware/errorHandler.js`.
- **Models**: 37 Mongoose `^9.13.4` schemas under `backend/models/` (reuse existing schemas before adding duplicates).

## Frontend Conventions (`frontend/`)

- **Routing & State**: Uses **React Router v7** (`^7.18.7`), React Query v3 (`react-query`), and contexts (`AuthContext`, `ProfileContext`, `SocketContext`, `CallContext`, `NotificationContext`, `ThemeContext`, `ConfirmContext`).
- **API Client**: Always route HTTP requests through `frontend/src/utils/api.js` (never raw `axios.create` or hardcoded Render URLs) so auth headers, CSRF tokens, `X-Mobile-App: capacitor`, correlation IDs, user-safe errors (`userSafeError.js`), and 3-backend failover work automatically.
- **Note**: `axios` is `^1.22.0`, `socket.io-client` is `^4.8.4`, `recharts` is `^3.11.3`.

## Verification Checklist

1. Confirm request/response field names match across route, service, model, and frontend caller.
2. Verify both cookie-based web auth and Bearer-token mobile auth flows remain compatible.
3. Confirm DB-unavailable paths fast-fail via `dbReady.js` (`503`, `Retry-After`) instead of hanging on Mongoose buffering.
4. Run relevant Jest tests in `backend/` (`npm test` uses `--experimental-vm-modules --runInBand --forceExit`) and verify React compiles cleanly.
