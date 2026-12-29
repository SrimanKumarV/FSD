---
name: ai-integration-engineering
description: >-
  Multi-provider AI integration rules for Alumnex Connect covering Groq primary
  inference, Google Gemini failover, offline heuristic fallback, timeouts,
  token optimization, and API key isolation. Use when working on
  backend/utils/aiHelper.js, backend/routes/ai.js, or AI career/resume features.
---

# AI Integration Engineering

Keep AI features fast, cost-efficient, resilient to provider outages, and strictly isolated on the backend.

## Verified AI Architecture (`backend/utils/aiHelper.js`)

- **Primary Provider**: Groq Cloud API (`GROQ_API_KEY`, models configured via `GROQ_MODEL` with fallback chain `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `openai/gpt-oss-20b`).
- **Secondary Failover**: Google Gemini API (`GEMINI_API_KEY`, models via `GEMINI_MODEL` with fallback chain `gemini-3.5-flash-lite`, `gemini-flash-latest`, `gemini-3.8-flash`).
- **Tertiary Offline Fallback**: `generateSmartFallbackReply(messages)` — deterministic heuristic engine providing platform navigation, resume/ATS guidance, and mentorship advice when external keys are missing or unreachable.
- **Routes & Engine**: `backend/routes/ai.js` (`/api/ai/*`) and `backend/utils/resumeEngine.js` (18-point PDF/DOCX resume analyzer using `pdf-parse: ^1.1.4`).

## Engineering Rules

1. **Zero frontend API keys**: Never reference `GROQ_API_KEY`, `GEMINI_API_KEY`, or any LLM key in `frontend/` code or `REACT_APP_*` variables.
2. **Failover & bounded timeouts**: Always use bounded request timeouts (`utils/fetchWithTimeout.js` or Axios `timeout`) and cascade cleanly on HTTP 429/5xx/timeouts—never leave requests hanging or retry infinitely.
3. **Token & cost discipline**: Trim/cap conversation history, resume text length, and `max_tokens`. Cache repeatable/static AI outputs in Redis (`utils/cache.js`) with explicit TTLs where appropriate.
4. **Prompt & output safety**: Treat user messages and uploaded resume PDF text as untrusted input (defend against prompt injection). Validate/sanitize structured JSON outputs before persisting or rendering.
5. **Graceful degradation**: Ensure AI endpoints return useful fallback responses or user-safe errors—never crash the route when providers hit rate limits or return malformed JSON.
6. **Do not burn live quotas** during automated tests; mock provider calls in Jest suites.
