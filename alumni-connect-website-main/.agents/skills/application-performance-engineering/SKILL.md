---
name: application-performance-engineering
description: >-
  Full-stack performance and resource-efficiency guidelines for Alumnex Connect
  covering React rendering, code splitting, bundle size, Express latency,
  MongoDB load, Redis caching, and 3-node Render free-tier constraints. Use
  when profiling, optimizing slow pages/endpoints, or reducing resource usage.
---

# Application Performance Engineering

Maximize responsiveness with minimal CPU, RAM, MongoDB Atlas connections, Redis memory, network traffic, and external API calls.

## Core Principle

Never optimize one service (e.g., frontend or primary backend) by shifting excessive load onto MongoDB Atlas, Redis Cloud, external APIs, or the backup Render instances.

## Frontend Optimization (`frontend/`)

1. **Code splitting & lazy loading**: Use `React.lazy` + `Suspense` for heavy route pages (`three`/`@react-three/fiber`, `recharts`, `react-simple-maps`, Admin panel).
2. **Avoid wasted renders**: Memoize expensive derived computations (`useMemo`), stabilize callbacks passed to deep lists (`useCallback`), and keep context updates tightly scoped so chat/call ticks don't re-render the whole app.
3. **Data fetching discipline**: Tune React Query `staleTime` and `cacheTime`; avoid aggressive polling intervals or refetching on every mount/focus for slowly changing data (leaderboards, institutions, alumni lists).
4. **Asset & bundle hygiene**: Prefer targeted imports (avoid pulling full `lodash` when a small helper suffices) and leverage Cloudinary transforms (`f_auto,q_auto`) for images.
5. **Build memory**: Production CRA build uses `GENERATE_SOURCEMAP=false DISABLE_ESLINT_PLUGIN=true NODE_OPTIONS=--max_old_space_size=4096`; avoid adding redundant heavy dependencies (note `three`, `recharts`, `d3-scale`, `lodash` are already present; `vite`, `underscore`, and `react-syntax-highlighter` were removed).

## Backend & Cluster Optimization (`backend/`)

1. **Response efficiency**: Keep `compression()` enabled, use `.lean()` and field projections, and paginate every list endpoint.
2. **Caching strategy**: Cache hot, shared read paths in Redis (`utils/cache.js`) with explicit TTLs and targeted invalidation on writes.
3. **Failover restraint**: Preserve bounded retry/backoff in `frontend/src/utils/api.js` so cold-starting Render instances aren't amplified into retry storms.
4. **No duplicate background work**: Keep cron jobs guarded by Redis distributed locks and keep background intervals modest.
5. **Measure before optimizing**: Capture concrete before/after metrics (build size, query time, response payload size) without running stress/load tests against production.
