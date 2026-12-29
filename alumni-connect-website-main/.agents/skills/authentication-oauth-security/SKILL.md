---
name: authentication-oauth-security
description: >-
  Authentication, authorization, RFC 6238 TOTP MFA, trusted devices, session
  revocation, RBAC, CSRF, and OAuth engineering rules for Alumnex Connect. Use
  when touching login, signup, MFA, sessions, OAuth, or protected routes.
---

# Authentication, MFA & OAuth Security

Preserve Alumnex Connect's dual web/mobile auth and RFC 6238 TOTP MFA architecture without weakening security or increasing unnecessary DB load.

## Verified Auth & MFA Architecture

- **Dual Token Resolution** (`backend/middleware/auth.js`):
  - `protect` checks `Authorization: Bearer <token>` first (Capacitor mobile / API clients), then falls back to `token` HTTP-only cookie.
  - Verifies JWT via `process.env.JWT_SECRET`, loads `User` without password, checks `isActive`, returns clear error codes (`NO_TOKEN`, `USER_NOT_FOUND`, `ACCOUNT_DEACTIVATED`, `TOKEN_EXPIRED`, `INVALID_TOKEN`).
- **MFA (RFC 6238 TOTP)** (`routes/mfa.js`, `services/mfaService.js`, `otpauth` + `qrcode`):
  - Backed by `MfaChallenge`, `MfaRecoveryRequest`, `TrustedDevice`, `UserSession`, and `SecurityEvent` models.
  - Supports recovery codes, trusted devices, session revocation, and mandatory MFA for admins.
- **CSRF Double-Submit Cookie** (`backend/middleware/csrf.js`):
  - Issues `XSRF-TOKEN` cookie and `X-CSRF-Token` response header; validates `X-XSRF-TOKEN` on mutating requests except Capacitor Bearer calls and strictly exempt unauthenticated/webhook paths.
- **Rate Limiting & Env Validation**: Dedicated limiters in `backend/middleware/rateLimiters.js`; startup validation in `backend/config/validateEnv.js`.
- **OAuth Providers**: Google Login (web + mobile callback), GitHub OAuth (web + mobile), and Google Calendar incremental OAuth with encrypted tokens (`utils/encryption.js`).

## Strict Rules

1. Never log, print, commit, or expose JWTs, TOTP secrets, recovery codes, OAuth secrets, `ENCRYPTION_KEY`, or Firebase JSON.
2. Never add routes to CSRF `exemptPaths` unless strictly unauthenticated or cryptographically verified webhooks.
3. Preserve server-side RBAC enforcement (`student`, `alumni`, `college`, `admin`) and admin mandatory MFA checks.
4. Keep `token` cookies `httpOnly`, `secure` (prod), and `sameSite: 'none'` (prod cross-origin) / `'lax'` (dev).
5. Note: `validateEnv.js` intentionally avoids generating an ephemeral per-boot `ENCRYPTION_KEY` so encrypted persisted chat messages stay readable across restarts.
6. Run relevant auth/MFA/RBAC Jest suites in `backend/tests/` after changes.
