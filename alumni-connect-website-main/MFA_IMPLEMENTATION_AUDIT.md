# Alumnex Connect — MFA Implementation Audit

**Date:** December 25, 2026  
**Branch:** `feature/mfa-totp-security`  
**Scope:** End-to-end authentication lifecycle audit prior to implementing commercial-grade RFC 6238 TOTP MFA, recovery codes, trusted devices, session revocation, account recovery, and administrator MFA enforcement.

---

## 1. Existing Architecture Summary

| Layer | Technology / Location | Notes |
| --- | --- | --- |
| Frontend | React 18 (`frontend/src`), React Router v7, Axios (`utils/api.js`), Tailwind CSS, Framer Motion, Capacitor (Android) | Lazy-loaded routes in `App.js`; `AuthContext.js` + `hooks/useAuthActions.js`; existing `AnimatedOTP.js` and `Verify2FA.js` (email/SMS only). |
| Backend | Node.js 22, Express 4 (`backend/server.js`), Mongoose 9 (MongoDB Atlas) | Routes mounted under `/api/*`. Double-submit CSRF (`middleware/csrf.js`), Helmet CSP, `express-rate-limit` (`middleware/rateLimiters.js`). |
| Crypto | `backend/utils/encryption.js` | AES-256-GCM (`iv:authTag:encryptedHex`) using `ENCRYPTION_KEY` / `GOOGLE_CALENDAR_ENCRYPTION_KEY`. Legacy fallback reads `JWT_SECRET`. |
| Email | `backend/utils/sendEmail.js` | Brevo SMTP Relay → Brevo HTTPS API → Nodemailer fallback SMTP. |
| Coordination / Cache | `backend/utils/coordinationRedis.js`, `backend/utils/cache.js` | Shared `SOCKET_REDIS_URL` for multi-instance coordination with safe local/in-memory fallback. |
| Production Topology | 3 Render backend instances (`frontend/src/utils/api.js`) | `alumnex-backend-backup.onrender.com`, `alumnex-backend-2.onrender.com`, `alumnex-backend-9y5t.onrender.com` with client-side failover/load balancing. |
| Auth Tokens | HS256 JWT (`JWT_SECRET`, `JWT_EXPIRE` default `7d`) | Stored in HTTP-only cookie (`token`) for web and `localStorage` (`alumnex_auth_token`) + Bearer header for Capacitor/mobile. |

---

## 2. Complete Authentication Entry-Point Inventory

| Entry Point | File | Current Behavior | MFA Gap / Vulnerability |
| --- | --- | --- | --- |
| `POST /api/auth/register` | `routes/auth.js`, `services/authService.js` | Creates unverified user, sends 6-digit email OTP | Plaintext `verificationOtp` in DB; no post-verification MFA invitation. |
| `POST /api/auth/verify-email` | `routes/auth.js`, `services/authService.js` | Marks `isVerified = true`, immediately issues JWT | Non-constant-time OTP compare; should invite optional TOTP setup. |
| `POST /api/auth/login` | `routes/auth.js`, `services/authService.js` | Checks password; if `twoFactorEnabled` or SMS 2FA, sends email/SMS OTP & `preAuthChallenge` JWT | No TOTP support, no trusted device, no admin mandatory MFA, plaintext `twoFactorOtp`, no recovery codes. |
| `POST /api/auth/google` | `routes/auth.js`, `services/authService.js` | Verifies Google ID token or userinfo; issues JWT immediately | **CRITICAL BYPASS:** Does not check `twoFactorEnabled` / MFA or admin mandatory MFA. |
| `POST /api/auth/github` | `routes/auth.js`, `services/authService.js` | Exchanges code, fetches GitHub profile/email; issues JWT immediately | **CRITICAL BYPASS:** Does not check `twoFactorEnabled` / MFA or admin mandatory MFA. |
| `POST /api/auth/oauth-complete` | `routes/auth.js`, `services/authService.js` | Creates new OAuth user (role restricted to `student`/`alumni`), issues JWT | Safe for new users; should flag `isNewUser: true` to show optional MFA setup invitation. |
| `GET /api/auth/mobile/google` & `/callback` | `routes/auth.js` | Server-side OAuth code exchange → deep link `?token=...` | **CRITICAL BYPASS:** Callback blindly mints full JWT and deep-links it without MFA enforcement. |
| `GET /api/auth/mobile/github` & `/callback` | `routes/auth.js` | Redirects authorization code to mobile deep link → calls `POST /api/auth/github` | Inherits `POST /api/auth/github` bypass until fixed. |
| `POST /api/auth/refresh` | `routes/auth.js`, `services/authService.js` | Refreshes JWT with `ignoreExpiration: true` up to 30 days | **CRITICAL BYPASS:** Does not check `sessionVersion`, session revocation, password change, or MFA verification; accepts restricted/non-access token types if they have an `id` claim. |
| `POST /api/auth/send-2fa` | `routes/auth.js`, `services/authService.js` | Dispatches email/SMS OTP with `2fa_pre_auth` challenge | Plaintext OTP stored in DB; no TOTP option. |
| `POST /api/auth/verify-2fa` | `routes/auth.js`, `services/authService.js` | Verifies email/SMS OTP against `2fa_pre_auth` challenge | Non-constant-time compare; no atomic replay check; no trusted device or session tracking. |
| `POST /api/auth/forgot-password` | `routes/auth.js`, `services/authService.js` | Generates 6-digit OTP, emails user (non-enumerating message) | Plaintext OTP stored in DB; no security event logging. |
| `POST /api/auth/verify-reset-otp` | `routes/auth.js`, `services/authService.js` | Checks reset OTP with 5-attempt cap | Non-constant-time compare; no short-lived reset grant token. |
| `POST /api/auth/reset-password` | `routes/auth.js`, `services/authService.js` | Updates password, clears OTP | **HIGH:** Does not invalidate existing sessions (`sessionVersion`), does not revoke trusted devices, does not send password-changed notification email. |
| `POST /api/auth/change-password` | `routes/auth.js`, `services/authService.js` | Requires `protect` + current password | Does not invalidate other sessions or send password-changed notification email. |
| `POST /api/auth/logout` | `routes/auth.js` | Clears cookies | Does not revoke individual `UserSession` record server-side. |
| `GET /api/auth/me` | `routes/auth.js` | Returns `user.getPrivateProfile()` | Must strip all new MFA secret/hash/internal fields. |
| `protect` middleware | `backend/middleware/auth.js` | Verifies HS256 JWT, loads User | **HIGH:** Must reject restricted challenge tokens (`decoded.type`), enforce `sessionVersion` (`decoded.sv`), enforce revoked `UserSession` (`decoded.sid`), and enforce admin MFA claim in `admin` middleware. |
| Socket.IO auth & `auth:refresh` | `backend/socket/socketHandler.js` | Verifies HS256 JWT on handshake and live refresh | Must apply the same token type and `sessionVersion` checks as `protect`. |
| `POST /api/users/profile/phone/*` | `backend/routes/users.js` | Sends/verifies phone OTP reusing `twoFactorOtp` field | Collides with `twoFactorOtp`; must keep existing behavior safe without corrupting TOTP MFA. |
| `POST /api/users/delete-request` / `DELETE /api/users/me` | `backend/routes/users.js` | Sends/verifies email OTP to delete account | Unrelated flow; preserved unchanged (and we should clean up MFA/session records on user deletion cascade). |

---

## 3. Critical Findings Summary

1. **OAuth MFA Bypass (Critical):** Both web and mobile Google/GitHub OAuth endpoints bypass existing 2FA and issue full session JWTs immediately.
2. **Unbounded/Unrevokable Session Refresh (Critical):** `POST /api/auth/refresh` accepts expired tokens for 30 days without verifying `sessionVersion`, session revocation, password change, or token purpose.
3. **Challenge/Token Confusion Risk (High):** `middleware/auth.js` and `socketHandler.js` only check `decoded.id`, not rejecting tokens with restricted `type` claims.
4. **No RFC 6238 TOTP Standard Support (Feature Gap):** Only email/SMS OTP exists.
5. **No Single-Use Recovery Codes or Lost-Authenticator Workflow (Feature Gap).**
6. **No Trusted Devices or Active Session Management (Feature Gap).**
7. **No Mandatory Administrator MFA Enforcement (High).**
8. **Password Reset Missing Session Invalidation & Security Alerts (High).**
9. **Plaintext OTP Storage & Non-Constant-Time Comparison (Medium-High):** OTPs in `User` should be hashed/compared using `crypto.timingSafeEqual` for newly generated values while remaining backwards-compatible with existing test mocks.
10. **Cross-Instance Encryption Safety (High):** TOTP secrets must NEVER be encrypted with an ephemeral per-boot random key in production across the 3 Render backends. Must fail closed if `ENCRYPTION_KEY` (or `GOOGLE_CALENDAR_ENCRYPTION_KEY`) is missing in production.

---

## 4. Non-Breaking Migration & Compatibility Principles

- **Existing accounts remain valid and untouched:** All new `User.mfa` fields are additive with safe defaults (`enabled: false`).
- **Existing password/OAuth logins continue unchanged** for non-admin users who have not enabled MFA.
- **Existing email/SMS `twoFactorEnabled` users** continue to work seamlessly alongside TOTP MFA.
- **OAuth callback URLs remain 100% unchanged** (`MOBILE_GOOGLE_REDIRECT_URI`, GitHub redirect URI, etc.).
- **Existing API contracts preserved:** New response flags (`requires2FA`, `mfaMethods`, `mfaChallengeToken`, `requiresMfaSetup`, `trustedDeviceApplied`) are strictly additive.
- **Zero destructive migrations:** No existing collections or fields are dropped or rewritten.
- **Existing security test suite preserved:** `phase1SecurityHardening.test.js`, `phase3SecurityHardening.test.js`, `authService.test.js`, and all 23 existing suites must continue passing.

---

## 5. Phased Implementation Plan

1. **Dependencies:** Install `otpauth` and `qrcode` in `backend/`.
2. **Models (Additive):** Extend `User.js` (`mfa`, `sessionVersion`, `passwordChangedAt`, cascade cleanup, profile redaction); create `MfaChallenge.js`, `TrustedDevice.js`, `UserSession.js`, `SecurityEvent.js`, `MfaRecoveryRequest.js`.
3. **Crypto & Email Foundations:** Create `utils/cryptoTokens.js` (SHA-256 hashing, timing-safe equality, recovery code generation, fail-closed AES-256-GCM TOTP secret encryption, UA parsing, IP masking) and `utils/securityEmailTemplates.js` (all 9 required notification templates + zero secret leakage).
4. **Core MFA Service:** Create `services/mfaService.js` implementing RFC 6238 TOTP enrollment/verification/replacement, atomic replay prevention, recovery codes, dual Redis+MongoDB cross-instance challenges, trusted devices, active sessions, security event audit logging, lost-authenticator recovery request workflow, and rate limiting/lockout.
5. **Auth Middleware & Entry Points:** Harden `middleware/auth.js`, `socket/socketHandler.js`, `middleware/csrf.js`, `middleware/rateLimiters.js`, `services/authService.js`, `routes/auth.js`, `routes/admin.js`, and mount `routes/mfa.js` at `/api/mfa`.
6. **Frontend Experience:**
   - Update `hooks/useAuthActions.js` and `AuthContext.js` for TOTP/recovery/trusted-device/admin-setup flows.
   - Upgrade `pages/auth/Verify2FA.js` with full TOTP 6-digit UI, paste/keyboard support, recovery code tab, "Trust this device for 30 days", lost-authenticator recovery link, expired challenge handling, and "Try another way" (legacy email/SMS when configured).
   - Add mandatory admin MFA enrollment step when `requiresMfaSetup: true` is returned during login.
   - Add optional post-email-verification MFA setup invitation modal in `pages/auth/VerifyEmail.js` (and newly linked OAuth accounts if desired) plus unobtrusive dismissible reminder banner in `pages/DefaultDashboard.js`.
   - Update `pages/auth/ForgotPassword.js` with explicit notice that MFA stays enabled after password reset and a link to lost-authenticator recovery.
   - Build comprehensive `components/settings/SecurityMfaCard.js` integrated into `pages/Settings.js` → Security tab (Authenticator App enable/disable/replace, Recovery Codes count/low-warning/regenerate, Trusted Devices list/revoke/revoke-all, Active Sessions list/revoke/sign-out-all, Security Activity log).
   - Add Lost Authenticator Recovery page (`pages/auth/AccountRecovery.js`, route `/account-recovery`) and Admin MFA Recovery Review panel in `pages/admin/AdminDashboard.js`.
7. **Automated Security & Regression Testing:** Add comprehensive `backend/tests/mfaSecuritySystem.test.js` covering enrollment, login, OAuth bypasses, replay, concurrency, recovery codes, password reset non-bypass, lost authenticator, trusted devices, admin mandatory MFA, cross-instance verification (Instance 1 → 2 → 3), Redis expiration, rate limits, secret redaction; run full backend suite + frontend tests + production build.
8. **Documentation:** Deliver `MFA_SECURITY_ARCHITECTURE.md`, `MFA_DEPLOYMENT_GUIDE.md`, and `MFA_TEST_REPORT.md`.
