const os = require('os');
const mongoose = require('mongoose');
const axios = require('axios');
const cache = require('../utils/cache');

const MAX_HISTORY_POINTS = 20;
const PROBE_TIMEOUT_MS = 5500;

const DEFAULT_BACKEND_FLEET = [
  { id: 'backend-1', name: 'Primary Backend (Backup)', url: 'https://alumnex-backend-backup.onrender.com', role: 'primary' },
  { id: 'backend-2', name: 'Backend Replica 2', url: 'https://alumnex-backend-2.onrender.com', role: 'replica' },
  { id: 'backend-3', name: 'Backend Replica 3', url: 'https://alumnex-backend-9y5t.onrender.com', role: 'replica' }
];

const DEFAULT_FRONTEND_URL = 'https://alumnex-connect.onrender.com';

// Bounded rolling telemetry history keyed by node id
const probeHistory = new Map();

function normalizeBaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let clean = rawUrl.trim().replace(/\/+$/, '');
  if (clean.endsWith('/api')) {
    clean = clean.slice(0, -4);
  }
  return clean;
}

function recordSample(nodeId, sample) {
  const existing = probeHistory.get(nodeId) || [];
  existing.push(sample);
  if (existing.length > MAX_HISTORY_POINTS) {
    existing.splice(0, existing.length - MAX_HISTORY_POINTS);
  }
  probeHistory.set(nodeId, existing);
  return [...existing];
}

function computeHistoryStats(history) {
  const samples = history.filter(h => typeof h.latencyMs === 'number');
  const okSamples = history.filter(h => h.status === 'healthy' || h.status === 'degraded');
  const uptimePercent = history.length > 0 ? Math.round((okSamples.length / history.length) * 100) : 100;

  if (samples.length === 0) {
    return { avgLatencyMs: null, p95LatencyMs: null, uptimePercent };
  }

  const sorted = samples.map(s => s.latencyMs).sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));

  return {
    avgLatencyMs: Math.round(sum / sorted.length),
    p95LatencyMs: sorted[p95Idx],
    uptimePercent
  };
}

function resolveFleetConfig() {
  let backends = DEFAULT_BACKEND_FLEET.map(b => ({ ...b }));

  if (process.env.FLEET_BACKEND_URLS) {
    const custom = process.env.FLEET_BACKEND_URLS.split(',')
      .map(u => normalizeBaseUrl(u))
      .filter(Boolean);
    if (custom.length > 0) {
      backends = custom.map((url, idx) => ({
        id: `backend-${idx + 1}`,
        name: idx === 0 ? 'Primary Backend' : `Backend Node ${idx + 1}`,
        url,
        role: idx === 0 ? 'primary' : 'replica'
      }));
    }
  }

  let frontendUrl = DEFAULT_FRONTEND_URL;
  const envFrontend = process.env.PORTAL_URL || process.env.FRONTEND_URL;
  if (envFrontend) {
    const candidates = envFrontend.split(',').map(normalizeBaseUrl).filter(Boolean);
    const httpsProd = candidates.find(u => u.startsWith('https://') && !u.includes('localhost'));
    if (httpsProd) {
      frontendUrl = httpsProd;
    } else if (candidates[0] && !candidates[0].includes('localhost')) {
      frontendUrl = candidates[0];
    }
  }

  return { backends, frontendUrl };
}

async function buildLocalHealthSnapshot() {
  const mongoState = mongoose.connection.readyState;
  const mongoHealthy = mongoState === 1;
  let redisStats = null;

  try {
    redisStats = typeof cache.getDiagnostics === 'function'
      ? await cache.getDiagnostics()
      : { mode: process.env.REDIS_URL ? 'redis' : 'memory-fallback', connected: true, status: 'healthy', latencyMs: 0 };
  } catch (err) {
    redisStats = { mode: 'unknown', connected: false, status: 'failing', lastError: err.message };
  }

  const mem = process.memoryUsage();
  const status = !mongoHealthy ? 'degraded' : (redisStats?.status === 'failing' ? 'degraded' : 'healthy');

  return {
    status,
    httpStatus: 200,
    latencyMs: redisStats?.latencyMs ?? 1,
    instance: process.env.RENDER_SERVICE_NAME || process.env.RENDER_EXTERNAL_URL || os.hostname(),
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    memory: {
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      heapTotalMb: Math.round(mem.heapTotal / (1024 * 1024))
    },
    mongodb: {
      status: mongoHealthy ? 'healthy' : 'failing',
      readyState: mongoState
    },
    redis: redisStats
  };
}

async function probeBackendNode(node, currentHostUrl) {
  const normalizedTarget = normalizeBaseUrl(node.url);
  const selfExternal = normalizeBaseUrl(process.env.RENDER_EXTERNAL_URL);
  const isSelf = Boolean(
    (selfExternal && normalizedTarget === selfExternal) ||
    (currentHostUrl && normalizedTarget === normalizeBaseUrl(currentHostUrl))
  );

  const startedAt = Date.now();

  if (isSelf) {
    const snap = await buildLocalHealthSnapshot();
    const history = recordSample(node.id, {
      ts: new Date().toISOString(),
      latencyMs: snap.latencyMs,
      status: snap.status
    });
    const stats = computeHistoryStats(history);
    return {
      ...node,
      isSelf: true,
      checkedAt: new Date().toISOString(),
      ...snap,
      ...stats,
      history,
      error: null
    };
  }

  try {
    const response = await axios.get(`${normalizedTarget}/api/health`, {
      timeout: PROBE_TIMEOUT_MS,
      validateStatus: () => true
    });
    const latencyMs = Date.now() - startedAt;
    const body = response.data && typeof response.data === 'object' ? response.data : {};

    const mongoDep = body.dependencies?.mongodb || null;
    const redisDep = body.dependencies?.redis || null;

    let status = 'down';
    if (response.status >= 200 && response.status < 300) {
      if (body.status === 'degraded' || mongoDep?.status === 'failing' || redisDep?.status === 'failing') {
        status = 'degraded';
      } else {
        status = 'healthy';
      }
    } else if (response.status === 503 || response.status === 502) {
      status = 'degraded';
    }

    const history = recordSample(node.id, {
      ts: new Date().toISOString(),
      latencyMs,
      status
    });
    const stats = computeHistoryStats(history);

    return {
      ...node,
      isSelf: false,
      checkedAt: new Date().toISOString(),
      status,
      httpStatus: response.status,
      latencyMs,
      instance: body.instance || null,
      uptimeSeconds: body.uptimeSeconds ?? (typeof body.uptime === 'number' ? Math.round(body.uptime) : null),
      nodeVersion: body.nodeVersion || null,
      memory: body.memory || null,
      mongodb: mongoDep,
      redis: redisDep,
      ...stats,
      history,
      error: response.status >= 400 ? `HTTP ${response.status}` : null
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const history = recordSample(node.id, {
      ts: new Date().toISOString(),
      latencyMs: null,
      status: 'down'
    });
    const stats = computeHistoryStats(history);
    return {
      ...node,
      isSelf: false,
      checkedAt: new Date().toISOString(),
      status: 'down',
      httpStatus: null,
      latencyMs,
      instance: null,
      uptimeSeconds: null,
      nodeVersion: null,
      memory: null,
      mongodb: null,
      redis: null,
      ...stats,
      history,
      error: err.code === 'ECONNABORTED' ? `Timeout after ${PROBE_TIMEOUT_MS}ms` : err.message
    };
  }
}

async function probeFrontendServer(frontendUrl) {
  const cleanUrl = normalizeBaseUrl(frontendUrl) || DEFAULT_FRONTEND_URL;
  const startedAt = Date.now();

  try {
    const [pageRes, versionRes] = await Promise.allSettled([
      axios.get(cleanUrl, {
        timeout: PROBE_TIMEOUT_MS,
        validateStatus: () => true,
        maxRedirects: 3
      }),
      axios.get(`${cleanUrl}/version.json`, {
        timeout: 3000,
        validateStatus: () => true
      })
    ]);

    const latencyMs = Date.now() - startedAt;
    if (pageRes.status !== 'fulfilled') {
      throw pageRes.reason || new Error('Frontend unreachable');
    }

    const res = pageRes.value;
    const headers = res.headers || {};
    const status = res.status >= 200 && res.status < 400 ? 'healthy' : 'down';

    let versionInfo = null;
    if (versionRes.status === 'fulfilled' && versionRes.value.status === 200 && typeof versionRes.value.data === 'object') {
      versionInfo = versionRes.value.data;
    }

    const history = recordSample('frontend-main', {
      ts: new Date().toISOString(),
      latencyMs,
      status
    });
    const stats = computeHistoryStats(history);

    return {
      id: 'frontend-main',
      name: 'Frontend Web App (Render Static)',
      url: cleanUrl,
      checkedAt: new Date().toISOString(),
      status,
      httpStatus: res.status,
      latencyMs,
      tls: cleanUrl.startsWith('https://'),
      headers: {
        hsts: Boolean(headers['strict-transport-security']),
        cacheControl: headers['cache-control'] || null,
        contentType: headers['content-type'] || null
      },
      version: versionInfo?.version || versionInfo?.build || null,
      ...stats,
      history,
      error: res.status >= 400 ? `HTTP ${res.status}` : null
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const history = recordSample('frontend-main', {
      ts: new Date().toISOString(),
      latencyMs: null,
      status: 'down'
    });
    const stats = computeHistoryStats(history);

    return {
      id: 'frontend-main',
      name: 'Frontend Web App (Render Static)',
      url: cleanUrl,
      checkedAt: new Date().toISOString(),
      status: 'down',
      httpStatus: null,
      latencyMs,
      tls: cleanUrl.startsWith('https://'),
      headers: null,
      version: null,
      ...stats,
      history,
      error: err.code === 'ECONNABORTED' ? `Timeout after ${PROBE_TIMEOUT_MS}ms` : err.message
    };
  }
}

async function getFleetHealth({ currentHost = null, protocol = 'https' } = {}) {
  const { backends, frontendUrl } = resolveFleetConfig();
  const currentHostUrl = currentHost ? `${protocol}://${currentHost}` : null;

  const [backendResults, frontendResult, localRedis] = await Promise.all([
    Promise.all(backends.map(node => probeBackendNode(node, currentHostUrl))),
    probeFrontendServer(frontendUrl),
    cache.getDiagnostics().catch(err => ({
      mode: 'unknown',
      connected: false,
      status: 'failing',
      lastError: err.message
    }))
  ]);

  const backendsHealthy = backendResults.filter(b => b.status === 'healthy').length;
  const backendsDegraded = backendResults.filter(b => b.status === 'degraded').length;
  const backendsDown = backendResults.filter(b => b.status === 'down').length;

  const redisNodes = backendResults.map(b => ({
    nodeId: b.id,
    nodeName: b.name,
    url: b.url,
    nodeStatus: b.status,
    mode: b.redis?.mode || (b.status === 'healthy' ? 'unknown' : 'unreachable'),
    configured: b.redis?.configured ?? null,
    connected: b.redis?.connected ?? null,
    status: b.redis?.status || (b.status === 'down' ? 'down' : 'unknown'),
    latencyMs: b.redis?.latencyMs ?? null,
    keysCount: b.redis?.keysCount ?? null,
    hitRatePercent: b.redis?.hitRatePercent ?? null,
    hits: b.redis?.hits ?? null,
    misses: b.redis?.misses ?? null,
    errors: b.redis?.errors ?? null
  }));

  const healthyLatencyValues = backendResults
    .filter(b => b.status !== 'down' && typeof b.latencyMs === 'number')
    .map(b => b.latencyMs);
  const fleetAvgLatencyMs = healthyLatencyValues.length > 0
    ? Math.round(healthyLatencyValues.reduce((a, v) => a + v, 0) / healthyLatencyValues.length)
    : null;

  const redisHealthyCount = redisNodes.filter(r => r.status === 'healthy').length;
  const redisFallbackCount = redisNodes.filter(r => r.mode === 'memory-fallback').length;

  let overallStatus = 'operational';
  if (backendsHealthy === 0 || frontendResult.status === 'down') {
    overallStatus = 'critical_outage';
  } else if (backendsDown > 0 || backendsDegraded > 0 || localRedis?.status === 'failing' || redisFallbackCount > 0) {
    overallStatus = 'degraded';
  }

  return {
    timestamp: new Date().toISOString(),
    summary: {
      overallStatus,
      backendsHealthy,
      backendsDegraded,
      backendsDown,
      backendsTotal: backendResults.length,
      frontendStatus: frontendResult.status,
      redisHealthyNodes: redisHealthyCount,
      redisFallbackNodes: redisFallbackCount,
      fleetAvgLatencyMs
    },
    backends: backendResults,
    redis: {
      localNode: localRedis,
      nodes: redisNodes
    },
    frontend: frontendResult
  };
}

module.exports = {
  getFleetHealth,
  resolveFleetConfig,
  buildLocalHealthSnapshot
};
