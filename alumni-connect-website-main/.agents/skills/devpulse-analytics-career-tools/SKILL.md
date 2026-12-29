---
name: devpulse-analytics-career-tools
description: >-
  DevPulse developer analytics, Activity Hub, Resume Analyzer, leaderboard, and
  external coding platform sync guidelines (GitHub, LeetCode, Codeforces,
  HackerRank, Judge0). Use when modifying DevPulse.js, ActivityHub.js,
  ResumeAnalyzer.js, devStatsFetcher.js, or activity sync services.
---

# DevPulse Analytics & Career Tools

Keep developer momentum analytics accurate, responsive, and frugal with external API calls.

## Verified Modules

- **Frontend Pages**: `DevPulse.js`, `ActivityHub.js`, `ResumeAnalyzer.js`, `DefaultResumeAnalyzer.js`, `Contests.js`, `Leaderboard.js`.
- **Backend Routes**: `routes/devActivity.js` (`/api/dev-activity`), `routes/activity.js` (`/api/activity`), `routes/contests.js` (`/api/contests`), `routes/leaderboard.js` (`/api/leaderboard`), `routes/ai.js` (`/api/ai`).
- **Backend Services & Utils**: `utils/devStatsFetcher.js`, `services/activityService.js`, `services/activitySyncOrchestrator.js`, `utils/fetchWithTimeout.js`, `utils/timezoneHelper.js`, `jobs/activityReminderCron.js`.
- **Models**: `DevProfile.js`, `ActivityRecord.js`, `ActivityGoal.js`, `Contest.js`, `ReminderPreference.js`.
- **Visualization**: `recharts` (`^3.9.2`), `react-calendar-heatmap`, `d3-scale`, `react-simple-maps`.

## Engineering Rules

1. **Preserve trust hierarchy**: Keep `API_VERIFIED`, `AUTO_DETECTED`, and `MANUAL` records strictly segregated so manual inputs cannot spoof verified metrics.
2. **Respect external API quotas**: Cache fetched GitHub/LeetCode/Codeforces/HackerRank profiles in Redis/MongoDB with sensible TTLs and use `fetchWithTimeout.js`; never trigger live scrapes on every page render.
3. **Resilient scraping/fetching**: Parse third-party responses defensively (handle missing fields, rate limits, HTTP 403/429) without overwriting previously valid cached stats with zeros.
4. **Prevent chart layout shifts**: Always wrap Recharts in sized containers (`ResponsiveContainer` with explicit parent height) and put wide heatmaps inside horizontal scroll containers for mobile widths.
5. **Resume Analyzer safety**: Bound PDF size/text before calling `aiHelper.js` and always degrade cleanly to heuristic feedback if LLM providers are unavailable.
6. **Cron coordination**: Guard scheduled syncs/reminders with Redis distributed locks (`cache.acquireLock`) so all 3 Render instances do not duplicate fetches or send duplicate emails/pushes.
