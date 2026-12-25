# Alumnex Connect — MFA Security Architecture

## 1. Design Goals & Standards

- **RFC 6238 TOTP Standard:** 6-digit codes, 30-second interval, HMAC-SHA1 (universal compatibility with Google Authenticator, Microsoft Authenticator, 2FAS, Authy, 1Password, Apple Passwords), 160-bit CSPRNG secret (`OTPAuth.Secret({ size: 20 })`), `±1` step clock-drift tolerance.
- **Zero-Trust Enforcement:** No password, Google OAuth, GitHub OAuth, mobile deep-link callback, or token refresh flow may bypass MFA once enabled.
- **Fail-Closed Cryptography:** AES-256-GCM (`iv:authTag:encryptedHex`) via `backend/utils/encryption.js` and `backend/utils/cryptoTokens.js`. In `NODE_ENV=production`, encrypting or decrypting TOTP secrets **aborts immediately** if neither `ENCRYPTION_KEY` nor `GOOGLE_CALENDAR_ENCRYPTION_KEY` is configured.
- **Three-Instance Render Consistency:** All three Render backend instances (`alumnex-backend-backup`, `alumnex-backend-2`, `alumnex-backend-9y5t`) share MongoDB Atlas (durable state, atomic replay locks, recovery code consumption, trusted devices, active sessions) and Redis (`SOCKET_REDIS_URL` via `coordinationRedis`) for temporary challenge mirroring and distributed rate limiting.

## 2. Database Schema Changes (Strictly Additive)

### `User` (`backend/models/User.js`)
- `mfa.enabled` (Boolean, default `false`)
- `mfa.method` (`'none' | 'totp' | 'email' | 'sms'`, default `'none'`)
- `mfa.totpSecretEncrypted` (`select: false`, AES-256-GCM ciphertext)
- `mfa.pendingTotpSecretEncrypted` (`select: false`, AES-256-GCM ciphertext)
- `mfa.pendingTotpExpiresAt` (`select: false`, 10-minute expiry)
- `mfa.lastUsedTimeStep` (`select: false`, atomic replay prevention integer)
- `mfa.failedAttempts` (`select: false`), `mfa.lockedUntil` (`select: false`)
- `mfa.recoveryCodes[]` (`select: false`, `{ hash, usedAt, createdAt }`)
- `mfa.enrolledAt`, `mfa.lastVerifiedAt`, `mfa.recoveryCodesGeneratedAt`, `mfa.replacedAt`, `mfa.disabledAt`
- `mfa.setupReminderDismissedAt`, `mfa.setupReminderSnoozedUntil`
- `sessionVersion` (Number, default `0`) — global revocation counter checked by `protect`, `optionalAuth`, `/api/auth/refresh`, and Socket.IO handshake/`auth:refresh`.
- `passwordChangedAt` (Date)
- Legacy `twoFactorEnabled` / `twoFactorOtp*` fields preserved for backwards compatibility; newly generated OTPs are SHA-256 hashed (`sha256:<hex>`) and compared via `crypto.timingSafeEqual`.

### New Collections (TTL-Indexed)
| Collection | Purpose | Security Controls |
| --- | --- | --- |
| `MfaChallenge` | Single-use cross-instance challenges (`login`, `oauth_login`, `mfa_setup`, `step_up`, `recovery_reset`) | SHA-256 hashed token, 10-min TTL, atomic `findOneAndUpdate({ consumedAt: null })`, max 5 attempts |
| `TrustedDevice` | Optional 30-day remembered devices (non-admin only) | SHA-256 hashed 32-byte random cookie (`HttpOnly`, `Secure`, `SameSite`), revocable individually or globally, never bypasses sensitive MFA ops |
| `UserSession` | Active sessions list & revocation | Opaque `sid` embedded in JWT, 7-day TTL, checked in `protect` and `/api/auth/refresh` |
| `SecurityEvent` | Immutable audit trail | 365-day retention TTL, strict `sanitizeMetadata()` allowlist/redaction (never stores OTPs, secrets, passwords, recovery codes, tokens) |
| `MfaRecoveryRequest` | Lost-authenticator + lost-codes workflow | Email verification moves request to `pending_review` (NEVER disables MFA alone); requires separate admin reviewer; completion token is single-use 24h |

## 3. Authentication & Token Invariants

1. **Restricted Token Rejection:** Any JWT containing `type` or `provider` claims (e.g., `2fa_pre_auth`, `mfa_setup_required`, `mobile_google_oauth`) is unconditionally rejected by `protect`, `optionalAuth`, `refreshToken`, and Socket.IO auth.
2. **Atomic TOTP Replay Prevention:** `verifyUserTotpAtomic` uses `User.findOneAndUpdate` requiring `lastUsedTimeStep < matchedStep` (or null/missing). Simultaneous verification across Render instances 1 and 2 guarantees strictly one winner.
3. **Atomic Recovery Code Consumption:** `verifyAndConsumeRecoveryCode` matches `'mfa.recoveryCodes': { $elemMatch: { hash, usedAt: null } }` and sets `usedAt` atomically.
4. **Password Reset Non-Bypass:** `resetPassword` updates password, increments `sessionVersion`, revokes all `UserSession` and `TrustedDevice` records, sends a security alert email, and **never** clears or disables `mfa` or `twoFactorEnabled`.
5. **No Downgrade to Email/SMS:** If TOTP MFA is enabled (`mfa.method === 'totp'`), `/api/auth/send-2fa` and `/api/auth/verify-2fa` reject attempts to fall back to email/SMS OTP.
6. **Mandatory Admin MFA:** Admin accounts without TOTP receive a restricted `mfa_setup` challenge on login (no session token issued), cannot disable their own MFA (`403`), cannot approve their own recovery request (`403`), and cannot access admin routes with a token carrying `mfa: false` (`403 ADMIN_MFA_REQUIRED`).
7. **Zero Secret Leakage:** `getPublicProfile()` omits `mfa` completely; `getPrivateProfile()` exposes only safe metadata (`enabled`, `method`, `enrolledAt`, `remainingRecoveryCodes`, reminder timestamps). Email templates never contain OTPs, setup keys, or recovery codes (except dedicated verification/reset dispatch codes).

## 4. API Surface Summary

### Public Challenge / Recovery Routes (`/api/mfa`)
- `POST /api/mfa/verify` — verify 6-digit TOTP against active challenge (optional `trustDevice`)
- `POST /api/mfa/recovery-code` — redeem single-use recovery code against active challenge
- `POST /api/mfa/setup-required/start` — initiate mandatory admin TOTP setup
- `POST /api/mfa/setup-required/confirm` — confirm mandatory admin TOTP setup & issue session
- `POST /api/mfa/recovery/initiate` — non-enumerating start of lost-authenticator recovery
- `POST /api/mfa/recovery/verify-email` — verify email ownership (advances to `pending_review`)
- `POST /api/mfa/recovery/complete` — finalize admin-approved recovery with single-use token

### Authenticated Management Routes (`/api/mfa`, `protect` + CSRF)
- `GET /api/mfa/status`
- `POST /api/mfa/enroll/start` / `POST /api/mfa/enroll/confirm` / `POST /api/mfa/enroll/dismiss-reminder`
- `POST /api/mfa/replace/start` / `POST /api/mfa/replace/confirm`
- `POST /api/mfa/disable`
- `POST /api/mfa/recovery-codes/regenerate`
- `GET /api/mfa/trusted-devices` / `DELETE /api/mfa/trusted-devices/:deviceId` / `DELETE /api/mfa/trusted-devices`
- `GET /api/mfa/sessions` / `DELETE /api/mfa/sessions/:sessionId` / `POST /api/mfa/sessions/revoke-all`
- `GET /api/mfa/security-events`

### Admin Compliance & Review Routes (`/api/admin/mfa`, `protect` + `admin`)
- `GET /api/admin/mfa/overview`
- `GET /api/admin/mfa/recovery-requests`
- `POST /api/admin/mfa/recovery-requests/:id/review`
