# Alumnex Connect — MFA Deployment Guide (3-Instance Render Topology)

## 1. Required Environment Variables

All three Render backend services must share identical values for:
- `alumnex-backend-backup`
- `alumnex-backend-2`
- `alumnex-backend-9y5t`

| Variable | Required in Production | Purpose |
| --- | --- | --- |
| `ENCRYPTION_KEY` | **YES (fail-closed for MFA)** | 32-byte (64-char hex or 44-char base64) AES-256-GCM key used to encrypt/decrypt TOTP secrets identically across all 3 Render instances. Falls back to `GOOGLE_CALENDAR_ENCRYPTION_KEY` if unset. |
| `JWT_SECRET` | **YES** | Shared HS256 signing secret across all 3 instances. |
| `MONGODB_URI` | **YES** | Shared MongoDB Atlas cluster storing `User`, `MfaChallenge`, `TrustedDevice`, `UserSession`, `SecurityEvent`, and `MfaRecoveryRequest`. |
| `SOCKET_REDIS_URL` | **Recommended** | Shared coordination Redis (Upstash / Redis Cloud) for cross-instance MFA challenge mirroring and distributed rate limiting. MongoDB guarantees correctness even if Redis is temporarily unavailable. |
| `ENFORCE_ADMIN_MFA` | Optional (default `true`) | Mandatory TOTP enrollment for `role === 'admin'`. Only set `false` temporarily for emergency break-glass maintenance. |
| `PORTAL_URL` / `FRONTEND_URL` | **YES** | Used to generate links in security alert and recovery-approval emails (`https://alumnex-connect.onrender.com`). |

Generate a cryptographically secure `ENCRYPTION_KEY`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Store it **only** in the Render Dashboard Environment Secrets (never commit to Git, never log).

## 2. Database Migration & Backwards Compatibility

- **No destructive migration required.** All new `User.mfa`, `sessionVersion`, and `passwordChangedAt` fields are optional with safe defaults (`enabled: false`, `sessionVersion: 0`).
- New collections (`mfachallenges`, `trusteddevices`, `usersessions`, `securityevents`, `mfarecoveryrequests`) and their TTL indexes are automatically created by Mongoose on startup.
- Existing non-admin users retain uninterrupted login via password, Google OAuth, and GitHub OAuth until they choose to enable MFA.
- Existing admin accounts will be prompted to complete mandatory TOTP setup on their next login (no password reset or account recreation required).

## 3. OAuth Callback URLs

No OAuth redirect/callback URLs were changed:
- Web Google OAuth continues posting to `POST /api/auth/google`.
- Mobile Google OAuth callback remains `GET /api/auth/mobile/google/callback` (now deep-linking `requires2FA=true&mfaChallengeToken=...` when MFA is required instead of issuing a session token!).
- GitHub OAuth continues posting to `POST /api/auth/github`.

## 4. Rollout Checklist

1. Set identical `ENCRYPTION_KEY` across all three Render backend services.
2. Verify `GET /api/health` on all three instances reports `status: "ok"`, MongoDB `healthy`, and Redis coordination status.
3. Deploy backend services first, then frontend static build (`render.yaml` unchanged).
4. Smoke-test:
   - Existing non-MFA user logs in normally.
   - Enroll a test user in Settings → Security → Enable Authenticator App; verify 10 recovery codes displayed once.
   - Log in with that test user via password and OAuth — verify TOTP challenge is required.
   - Verify password reset does NOT disable MFA.
   - Verify an admin account without MFA is guided through mandatory enrollment before dashboard access.
   - Verify `node scripts/verify-cloud-env.js --probe` passes without exposing secrets.
5. Monitor `SecurityEvent` logs for unexpected `MFA_FAILED` or `ADMIN_MFA_ENFORCED` spikes.

## 5. Key Rotation Note

Do **not** rotate `ENCRYPTION_KEY` blindly without re-encrypting existing `mfa.totpSecretEncrypted` values in MongoDB, or existing users' TOTP codes will fail decryption until re-enrolled via recovery code or admin recovery. If rotation is required, introduce a dual-key decryption window (`PREVIOUS_ENCRYPTION_KEY`) before removing the old key.
