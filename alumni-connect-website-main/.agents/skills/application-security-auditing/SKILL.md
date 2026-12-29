---
name: application-security-auditing
description: >-
  Security auditing and OWASP Top 10 review guidelines tailored to Alumnex
  Connect (Helmet, render.yaml CSP, CORS, CSRF, rateLimiters.js, MFA TOTP,
  ssrfValidator.js, escapeRegex.js, safePath.js, RBAC, and dependency audits).
  Use when reviewing security posture, auditing endpoints/PRs, or checking deps.
---

# Application Security Auditing

Never weaken existing security controls to work around a bug or failing test.

## Verified Security Controls to Preserve (`82e782e`)

- **Headers & CSP**: `helmet` in `backend/server.js` plus static-site CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy` in `render.yaml`.
- **Network & Input Hardening**: `cors` allowlist, double-submit cookie CSRF (`middleware/csrf.js`), `express-mongo-sanitize`, `hpp`, `middleware/rateLimiters.js`, `utils/ssrfValidator.js`, `utils/escapeRegex.js`, `utils/safePath.js`, `frontend/src/utils/safeUrl.js`.
- **Auth & MFA**: JWT dual cookie/Bearer auth, RFC 6238 TOTP MFA (`routes/mfa.js`, `services/mfaService.js`), trusted devices, session revocation, admin mandatory MFA, `config/validateEnv.js`.
- **Data & Content Safety**: `bcryptjs`, `utils/encryption.js` (no ephemeral per-boot fallback), `utils/cryptoTokens.js`, `utils/moderation.js`, `SecurityEvent` logging.

## Audit Checklist

1. **Access Control & IDOR (OWASP A01)**: Verify ownership (`req.user._id`), block/privacy checks (`utils/blockHelper.js`), and server-side RBAC (`admin`, `alumni`, `college`).
2. **Injection, ReDoS & XSS (OWASP A03)**: Always use `escapeRegex.js` for user regex inputs; flag raw `$where`, `dangerouslySetInnerHTML`, unsafe `safeUrl` bypasses, or unescaped markup.
3. **Secrets Hygiene (OWASP A02/A05)**: Never print, commit, or read `.env*`, `*-firebase-adminsdk-*.json`, `google-services.json`, or `service-account.json`. Keep all server/API/TURN/LiveKit keys out of `REACT_APP_*`.
4. **SSRF & Path Traversal (OWASP A01/A10)**: Route user-supplied outbound URLs through `ssrfValidator.js` and file paths through `safePath.js`.
5. **Auth, MFA & Session Safety (OWASP A07)**: Check cookie flags, OAuth redirects, CSRF exemptions, rate limiters, and MFA enforcement.
6. **Dependency Auditing**: Run `npm audit --omit=dev` locally in `backend/`, `frontend/`, and `mobile-wrapper/` when reviewing vulnerabilities; never run `--force` upgrades blindly.
7. **Error Hygiene**: Never leak stack traces, DB URIs, or internal tokens (`errorHandler.js`, `userSafeError.js`).
