# External Community Skills Registry

This file records verified external skills installed in `.agents/skills/` for provenance and auditing.

| Skill | Source Repository | Commit SHA | Commit Date | License | Verification Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `frontend-design` | `https://github.com/anthropics/skills` (`skills/frontend-design`) | `719bc4d770751e89b8937629f83a2f87bcdef070` | `2026-12-22` | See `frontend-design/LICENSE.txt` | Official Anthropic repository; markdown-only guidance complementing `alumnex-ui-ux-engineering` (no executable scripts). |

## Evaluated & Skipped

- `webapp-testing` (`anthropics/skills`) — Uses Python Playwright (`with_server.py`); skipped to avoid duplication with existing Node Playwright (`frontend/e2e/playwright.config.js`), Cypress (`frontend/cypress.config.js`), and the IDE's built-in `browser` subagent.
- Document/Office skills (`docx`, `pdf`, `pptx`, `xlsx`) — Not needed for Alumnex Connect runtime/app development.
