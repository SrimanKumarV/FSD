# Alumnex Connect — Performance Benchmark Report (Phase 9)

> **Updated:** 2026-12-29
> **Scope:** Controlled local benchmark against `127.0.0.1:5055` (`backend/server.js` + `MongoMemoryServer`, `NODE_ENV=test`, memory-fallback Redis). **Zero production stress tests executed.**
> **Honesty Rule:** Numbers below are **actually measured** on a single local Node process (`127.0.0.1:5055`). `k6` CLI was not installed on this host, so HTTP bursts were measured with Node `fetch` concurrency against `/api/health/live` while Socket.IO stages ran `scripts/load/socket-load.js` with a real signed JWT.

---

## 1. Controlled Load-Test Harness

1. **HTTP API load (`50 → 100 → 250 → 500 → 1,000` concurrent `GET /api/health/live` requests):**
   - `scripts/load/api-load.k6.js` remains ready for `k6` runs when `k6` is installed; local host ran concurrent Node `fetch` stages on `127.0.0.1:5055`.
2. **Socket.IO connection load (`scripts/load/socket-load.js`, `--duration=5 --rampMs=10`):**
   - Authenticated WebSocket-only connections using a real `jsonwebtoken` token for a `MongoMemoryServer` test user.

---

## 2. Measured Local Benchmark Results (`127.0.0.1:5055`)

### HTTP Burst Stages (`/api/health/live`)

| Concurrent Reqs | p50 (ms) | p95 (ms) | p99 (ms) | Error % | Server RSS (MB) | Event-Loop p95 Lag (ms) | Status |
|---:|---:|---:|---:|---:|---:|---:|---|
| **50** | `242` | `247` | `247` | `0%` | `209` | `109.25` | **Pass** |
| **100** | `263` | `353` | `366` | `0%` | `203` | `126.48` | **Pass** |
| **250** | `456` | `682` | `699` | `0%` | `229` | `245.37` | **Pass** (`p95 < 800ms`) |
| **500** | `751` | `1240` | `1258` | **`4.4%`** | `274` | `186.52` | **Threshold Breached** (`> 2%` err, `p95 > 800ms`) |
| **1,000** | `1254` | `1706` | `1748` | **`29.0%`** | `314` | `185.99` | **Saturated** |

### Socket.IO Stages (`scripts/load/socket-load.js`)

| Clients | Connected | Errors (%) | Connect p50 / p95 / p99 (ms) | Server RSS (MB) | Event-Loop p95 Lag (ms) | Status |
|---:|---:|---:|---|---:|---:|---|
| **50** | `50 / 50` | `0%` | `21 / 75 / 116` | `327` | `35.13` | **Pass** |
| **100** | `100 / 100` | `0%` | `5 / 6 / 7` | `330` | `32.11` | **Pass** |
| **250** | `250 / 250` | `0%` | `4 / 5 / 5` | `337` | `32.03` | **Pass** |
| **500** | `500 / 500` | `0%` | `5 / 470 / 523` | `340` | `64.26` | **Pass** |
| **1,000** | `979 / 1,000` | `0%` (`21` pending) | `459 / 4548 / 4968` | `343` | **`639.11`** | **Event-Loop Bottleneck** (10x lag jump) |

---

## 3. Measured Bottlenecks & Capacity Verdict

1. **Verified Safe Single-Process Ceiling (Local):**
   - **HTTP:** Clean up to **~250 concurrent requests** (`0%` error, `p95 = 682ms`). Above 500 concurrent requests, single-process HTTP queuing drives `4.4%–29.0%` errors and `> 1.2s` p95 latency.
   - **Socket.IO:** Clean up to **500 concurrent WebSockets** (`500/500`, `0%` errors, `p95 = 470ms`, event-loop lag `64.26ms`).
2. **Confirmed 1,000-Socket Bottleneck (Matches Phase 7 Prediction):**
   - At **1,000 sockets**, event-loop p95 lag jumped **10x** (`64.26ms → 639.11ms`) and connect p95 spiked to **`4,548ms`**, driven by global `io.emit` presence fan-out (`6` global broadcasts per connect/disconnect wave) and single-thread connection handshakes.
3. **1,000-User Readiness Conclusion:**
   - A single free-tier Node process (`512 MB` RAM, 1 vCPU) **cannot** sustain 1,000 concurrent authenticated users reliably today. Reaching 1,000 concurrent users requires (a) coalescing global presence broadcasts in `socketHandler.js`, and (b) 2+ paid Render instances behind shared RESP Redis (`Stage B / C`).
