---
name: release-qa-devops-engineering
description: >-
  Testing, QA automation, CI/CD, render.yaml deployment verification, cloud env
  checks, and release engineering guide for Alumnex Connect (Jest, Supertest,
  mongodb-memory-server, React Testing Library, Playwright, Cypress, GitHub
  Actions). Use when writing tests, debugging CI, or preparing releases.
---

# Release, QA & DevOps Engineering

Verify changes using the repository's actual testing and CI stack (`82e782e`). Never deploy to production automatically or run load tests against production.

## Verified Test & CI Stack

- **Backend Unit/Integration**: `cd backend && npm test` runs `node --experimental-vm-modules ./node_modules/jest/bin/jest.js --runInBand --forceExit` (`backend/jest.config.js`, `supertest`, `mongodb-memory-server`, **30 test files** under `backend/tests/`).
- **Frontend Unit**: `cd frontend && npm test` (`react-scripts test`, `@testing-library/react`, includes `ThemeSystem.test.js`, `SocketPresence.test.js`, `CallContextRelay.test.js`, `fileDownload.test.js`).
- **Frontend Build**: `cd frontend && npm run build` (`GENERATE_SOURCEMAP=false DISABLE_ESLINT_PLUGIN=true NODE_OPTIONS=--max_old_space_size=4096`).
- **E2E**: Playwright (`frontend/e2e/playwright.config.js`, Desktop 1280×800 & Mobile 390×844) and Cypress (`frontend/cypress.config.js`, `cypress: ^15.20.1`).
- **Deployment & Env Check**: `render.yaml`, `scripts/verify-cloud-env.js`, `docs/render-deployment.md`.
- **GitHub Actions**: `.github/workflows/test.yml`, `build-apk.yml` (Java 17 + Firebase validation), `production-monitor.yml`.

## Pre-Release Verification Checklist

1. Confirm `npm ci` / `npm install` matches updated `package-lock.json` files after pulls.
2. Frontend production build passes (`cd frontend && npm run build`).
3. Backend Jest suite passes (`cd backend && npm test`) with `NODE_ENV=test`.
4. Check critical flows: Auth + MFA TOTP, RBAC, DB readiness (`503` guard), 3-backend failover, Socket.IO + `SOCKET_REDIS_URL`, Twilio NTS TURN / LiveKit SFU readiness, `/api/health`.
5. No secrets, `.env*`, or Firebase credentials staged in Git (`git status --short`).
6. Require explicit user authorization before pushing release tags, changing Render env vars, or triggering deployments.
