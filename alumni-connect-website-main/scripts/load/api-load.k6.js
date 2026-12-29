import http from 'k6/http';
import { check, sleep } from 'k6';

/**
 * Controlled k6 HTTP API load test for Alumnex Connect (Phase 9).
 *
 * SAFETY: Defaults to local http://127.0.0.1:5000 and refuses to target
 * production *.onrender.com hosts unless ALLOW_NON_LOCAL_TARGET=true is set.
 *
 * Usage:
 *   k6 run -e TARGET_STAGE=50 scripts/load/api-load.k6.js
 *   k6 run -e BASE_URL=http://127.0.0.1:5000 -e TARGET_STAGE=250 scripts/load/api-load.k6.js
 */

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:5000').replace(/\/+$/, '');
const STAGE_VUS = Math.max(1, Number(__ENV.TARGET_STAGE || 50));
const ALLOW_REMOTE = __ENV.ALLOW_NON_LOCAL_TARGET === 'true';

if (/\.onrender\.com/i.test(BASE_URL) && !ALLOW_REMOTE) {
  throw new Error(
    `Refusing to run load test against Render host (${BASE_URL}). ` +
    'Target a local or staging server, or pass ALLOW_NON_LOCAL_TARGET=true with explicit approval.'
  );
}

export const options = {
  stages: [
    { duration: '20s', target: STAGE_VUS },
    { duration: '40s', target: STAGE_VUS },
    { duration: '15s', target: 0 }
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'], // < 2% error rate
    http_req_duration: ['p(95)<800', 'p(99)<1500']
  }
};

export default function () {
  // 1. Lightweight liveness probe (does not hit Redis/MongoDB)
  const liveRes = http.get(`${BASE_URL}/api/health/live`, { tags: { endpoint: 'health_live' } });
  check(liveRes, {
    'health/live 200': (r) => r.status === 200
  });

  // 2. Cached readiness probe (respects server-side diagnostic cache; never uses ?fresh=true in loops)
  const healthRes = http.get(`${BASE_URL}/api/health`, { tags: { endpoint: 'health_cached' } });
  check(healthRes, {
    'health 200 or 503': (r) => r.status === 200 || r.status === 503
  });

  // 3. Optional authenticated read path when AUTH_TOKEN is supplied via env
  if (__ENV.AUTH_TOKEN) {
    const meRes = http.get(`${BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${__ENV.AUTH_TOKEN}` },
      tags: { endpoint: 'auth_me' }
    });
    check(meRes, {
      'auth/me 200': (r) => r.status === 200
    });
  }

  sleep(1);
}
