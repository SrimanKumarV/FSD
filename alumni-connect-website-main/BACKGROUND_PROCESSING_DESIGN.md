# Alumnex Connect — Durable Background Processing Design (Phase 6)

> **Date:** 2026-12-29
> **Branch:** `feat/zero-budget-architecture`
> **Artifacts Added:**
> - [NotificationOutbox.js](file:///e:/FSD%20LAB/Micro-project/alumni-connect-website-main/backend/models/NotificationOutbox.js)
> - [notificationOutboxProcessor.js](file:///e:/FSD%20LAB/Micro-project/alumni-connect-website-main/backend/services/notificationOutboxProcessor.js)
> - [notificationOutbox.test.js](file:///e:/FSD%20LAB/Micro-project/alumni-connect-website-main/backend/tests/notificationOutbox.test.js)

---

## 1. Problem Statement

Previously, `Notification.createNotification` dispatched Web Push, Android FCM, and Email side effects via unpersisted in-process promises (`notificationDispatcher.dispatchFromNotification(saved).catch(...)`). On **Render Free** (`512 MB` RAM, spin-down, OOM restarts), any in-flight side effect is silently lost if the process crashes or sleeps before delivery completes.

---

## 2. Outbox Architecture

```mermaid
flowchart LR
  API["API / Domain Service"] -->|"enqueueOutboxEvent(eventKey)"| DB[("MongoDB: NotificationOutbox")]
  LOOP["Bounded Processor Loop\n(in-process today / standalone worker later)"] -->|"claimNextBatch (atomic findOneAndUpdate)"| DB
  LOOP -->|"handler(job)"| CH["Web Push / FCM / Email"]
  CH -->|"OK"| SENT["status = sent"]
  CH -->|"Transient Error"| RETRY["status = failed\nnextAttemptAt += 2^(n-1) * base"]
  CH -->|"attempts >= maxAttempts"| DEAD["status = dead\nlastError recorded"]
```

### Lifecycle States

| Status | Meaning | Transition |
|---|---|---|
| `pending` | Newly persisted, waiting for first attempt | Claimed when `nextAttemptAt <= now` |
| `processing` | Atomically locked by a worker (`lockedAt`, `lockedBy`) | Completed -> `sent`, transient error -> `failed`, exhausted -> `dead`, or stale lock recovered after `staleLockMs` (default `5 min`) |
| `failed` | Waiting for retry after exponential backoff | Re-claimed when `nextAttemptAt <= now` |
| `sent` | Delivered successfully (`processedAt` recorded) | Auto-purged by Atlas TTL after 14 days |
| `dead` | Exhausted `maxAttempts` (default `5`); retained for inspection | Auto-purged by Atlas TTL after 14 days |

---

## 3. Reliability & Zero-Budget Guardrails

1. **Idempotency & duplicate prevention:**
   Unique index on `eventKey`. Duplicate enqueue attempts hit MongoDB `E11000` and return `{ enqueued: false, duplicate: true, record: existing }` cleanly.
2. **Bounded processing & API protection:**
   - Default `batchSize: 5` (loop) / `10` (direct call), hard-capped at `25`.
   - Sequential execution inside a batch prevents sudden CPU/RAM/socket spikes that could starve live Express API requests on a `512 MB` instance.
   - `loopRunning` mutex prevents overlapping intervals.
   - `activeLoopTimer.unref()` ensures the timer never blocks graceful shutdown.
3. **Exponential backoff:**
   `min(30 min, 5s * 2^(attempts - 1))` (`5s`, `10s`, `20s`, `40s`, `80s`, ...).
4. **Safe restart & Render Free sleep recovery:**
   - Any job left in `processing` by a crashed/slept process whose `lockedAt <= now - 5 min` is automatically reclaimed on the next run.
   - While Render Free is asleep, queued jobs remain durable in MongoDB Atlas and drain automatically in bounded batches once the service wakes.
5. **Automatic storage hygiene:**
   `expiresAt` TTL index (`{ expireAfterSeconds: 0 }`) purges records after **14 days** so Atlas M0 storage never grows unbounded.

---

## 4. Clean Extraction Path to Standalone Worker

`notificationOutboxProcessor.js` does **not** auto-start a timer on `require()`. Today it can be wired into the single canonical backend (`startOutboxLoop`) with low frequency (`intervalMs: 30000`, `batchSize: 5`). Later, moving to a paid dedicated worker requires zero schema changes: simply run a separate entrypoint calling `startOutboxLoop({ handler, workerId })` and disable the loop on web dynos.

---

## 5. Rollout Status

- **Model & processor implemented and unit-tested** against `mongodb-memory-server` (zero changes to existing `notificationDispatcher` hot paths yet so zero risk to live flows).
- Follow-up wiring (optional): route non-urgent email/push side effects in `Notification.createNotification` through `enqueueOutboxEvent` and register `startOutboxLoop` inside the post-connect hook in `backend/server.js`.
