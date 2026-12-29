# Alumnex Connect — Performance Benchmark Report (Phase 9)

> **Date:** 2026-12-29
> **Branch:** `feat/zero-budget-architecture`
> **Safety Status:** Controlled load-test scripts created; **zero production stress tests executed**.
> **Honesty Rule:** No throughput, latency, or 1,000-user capacity claims are fabricated. Every stage below remains **Pending measurement** until executed against a local or dedicated staging instance.

---

## 1. Controlled Load-Test Harness

Two reusable scripts live under `scripts/load/`. Both **default to `http://127.0.0.1:5000`** and hard-refuse `*.onrender.com` targets unless `ALLOW_NON_LOCAL_TARGET=true` is explicitly set:

1. **HTTP API load test (`scripts/load/api-load.k6.js`)** — staged k6 test hitting `/api/health/live`, cached `/api/health` (never `?fresh=true`), and optional authenticated `/api/auth/me`:
   ```bash
   k6 run -e BASE_URL=http://127.0.0.1:5000 -e TARGET_STAGE=50 scripts/load/api-load.k6.js
   k6 run -e BASE_URL=http://127.0.0.1:5000 -e TARGET_STAGE=100 scripts/load/api-load.k6.js
   k6 run -e BASE_URL=http://127.0.0.1:5000 -e TARGET_STAGE=250 scripts/load/api-load.k6.js
   k6 run -e BASE_URL=http://127.0.0.1:5000 -e TARGET_STAGE=500 scripts/load/api-load.k6.js
   k6 run -e BASE_URL=http://127.0.0.1:5000 -e TARGET_STAGE=1000 scripts/load/api-load.k6.js
   ```
   Thresholds: `http_req_failed < 2%`, `p(95) < 800ms`, `p(99) < 1500ms`.

2. **Socket.IO connection load test (`scripts/load/socket-load.js`)** — ramped WebSocket-only client test measuring connection success rate, error rate, `p50`/`p95`/`p99` connect latency, and disconnect stability:
   ```bash
   AUTH_TOKEN=<test-jwt> node scripts/load/socket-load.js --target=http://127.0.0.1:5000 --clients=50 --duration=30
   ```

---

## 2. Measurement Matrix (Fill After Local / Staging Runs)

### API Stages (k6)

| VUs | p50 (ms) | p95 (ms) | p99 (ms) | Error % | Server RSS (MB) | Event-Loop Lag (ms) | Status |
|---:|---:|---:|---:|---:|---:|---:|---|
| 50 | — | — | — | — | — | — | Pending local/staging run |
| 100 | — | — | — | — | — | — | Pending local/staging run |
| 250 | — | — | — | — | — | — | Pending local/staging run |
| 500 | — | — | — | — | — | — | Pending local/staging run |
| 1,000 | — | — | — | — | — | — | Pending local/staging run |

### Socket.IO Stages

| Clients | Connected | Errors (%) | Connect p50 / p95 / p99 (ms) | Server RSS (MB) | Redis Conns | Status |
|---:|---:|---:|---|---:|---:|---|
| 50 | — | — | — | — | — | Pending local/staging run |
| 100 | — | — | — | — | — | Pending local/staging run |
| 250 | — | — | — | — | — | Pending local/staging run |
| 500 | — | — | — | — | — | Pending local/staging run |
| 1,000 | — | — | — | — | — | Pending local/staging run |

---

## 3. Verified Bottlenecks to Watch During Staged Runs

Based on Phases 1–7 code audits, expect the first bottlenecks at higher VU counts to appear in this order:

1. **Global presence fan-out (`socketHandler.js`, 6 `io.emit` calls):** $O(N^2)$ outbound traffic during reconnect waves at 500–1,000 concurrent sockets.
2. **Memory ceiling on Render Free (`512 MB` RAM):** per-socket zlib buffers (`perMessageDeflate` default) + Express request buffers. Monitor `process.memoryUsage().rss`.
3. **Unprojected `.populate()` chains in `Notification.js`:** 8 populates without `.lean()` increase response payload size and Atlas M0 CPU.
4. **MongoDB Atlas M0 pool & IOPS:** `maxPoolSize: 10` per backend will queue read/write bursts once sustained concurrent DB ops exceed pool throughput.
5. **Single-threaded Node event loop:** synchronous JSON serialization or large aggregations can spike `p99` latency before CPU saturates.

---

## 4. Environment Check

- **k6 CLI:** Run `k6 version` before executing `api-load.k6.js` (install from `https://k6.io` if not installed locally).
- **Socket.IO client:** `scripts/load/socket-load.js` automatically resolves `frontend/node_modules/socket.io-client` when run from the repo root.
