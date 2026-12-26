const os = require('os');
const mongoose = require('mongoose');
const axios = require('axios');
const cache = require('../utils/cache');
const coordinationRedis = require('../utils/coordinationRedis');
const { getWebRtcReadiness } = require('../routes/calls');

const MAX_HISTORY_POINTS = 20;
const PROBE_TIMEOUT_MS = 5500;
const FLEET_CACHE_TTL_MS = Math.max(15000, Number(process.env.FLEET_CACHE_TTL_MS || 60000));
const STALE_THRESHOLD_MS = Math.max(FLEET_CACHE_TTL_MS * 2, Number(process.env.FLEET_STALE_THRESHOLD_MS || 180000));
const DB_STATS_CACHE_TTL_MS = Math.max(60000, Number(process.env.DB_STATS_CACHE_TTL_MS || 300000)); // 5 minutes for db.stats()
const EXT_SUBPROBE_CACHE_TTL_MS = Math.max(120000, Number(process.env.EXT_SUBPROBE_CACHE_TTL_MS || 600000)); // 10 minutes for external pings

let cachedFleetResult = null;
let cachedFleetAt = 0;
let lastSuccessfulCheckAt = null;
let inFlightFleetPromise = null;
let cachedDbStats = null;
let cachedDbStatsAt = 0;
let cachedExtProviders = null;
let cachedExtProvidersAt = 0;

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
  const uptimePercent = history.length > 0 ? Math.round((okSamples.length / history.length) * 100) : null;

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

  let coordStats = null;
  try {
    coordStats = typeof coordinationRedis.getDiagnostics === 'function'
      ? await coordinationRedis.getDiagnostics()
      : null;
  } catch (err) {
    coordStats = { mode: 'unknown', sharedConfigured: Boolean(process.env.SOCKET_REDIS_URL), crossInstanceCoordinated: false, connected: false, status: 'failing', lastError: err.message };
  }
  const webrtc = typeof getWebRtcReadiness === 'function' ? getWebRtcReadiness() : null;

  const mem = process.memoryUsage();
  const status = !mongoHealthy
    ? 'degraded'
    : (redisStats?.status === 'failing' || (coordStats?.sharedConfigured && coordStats?.status === 'failing')
        ? 'degraded'
        : 'healthy');

  return {
    status,
    httpStatus: 200,
    latencyMs: redisStats?.latencyMs ?? null,
    instance: process.env.RENDER_SERVICE_NAME || process.env.RENDER_EXTERNAL_URL || os.hostname(),
    deploymentVersion: process.env.RENDER_GIT_COMMIT ? process.env.RENDER_GIT_COMMIT.slice(0, 8) : null,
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
    redis: redisStats,
    coordinationRedis: coordStats,
    webrtcTurn: webrtc?.turn || null,
    livekitSfu: webrtc?.livekit || null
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
    const coordDep = body.dependencies?.coordinationRedis || null;

    let status = 'down';
    if (response.status >= 200 && response.status < 300) {
      if (
        body.status === 'degraded' ||
        mongoDep?.status === 'failing' ||
        redisDep?.status === 'failing' ||
        (coordDep?.sharedConfigured && coordDep?.status === 'failing')
      ) {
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
      coordinationRedis: coordDep,
      webrtcTurn: body.dependencies?.webrtcTurn || null,
      livekitSfu: body.dependencies?.livekitSfu || null,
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
        csp: Boolean(headers['content-security-policy']),
        xFrameOptions: headers['x-frame-options'] || null,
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

async function probeExternalServices({ forceRefresh = false } = {}) {
  const readyStateMap = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  const mongoState = mongoose.connection.readyState;
  const mongoDetails = {
    status: mongoState === 1 ? 'healthy' : 'down',
    readyState: mongoState,
    readyStateLabel: readyStateMap[mongoState] || 'unknown',
    host: mongoose.connection.host || null,
    dbName: mongoose.connection.name || null,
    latencyMs: null,
    collections: cachedDbStats?.collections ?? null,
    objects: cachedDbStats?.objects ?? null,
    dataSizeMb: cachedDbStats?.dataSizeMb ?? null,
    storageSizeMb: cachedDbStats?.storageSizeMb ?? null,
    indexes: cachedDbStats?.indexes ?? null
  };

  const nowMs = Date.now();
  const dbCacheFresh = !forceRefresh && cachedDbStats && (nowMs - cachedDbStatsAt) < DB_STATS_CACHE_TTL_MS;

  if (mongoState === 1 && mongoose.connection.db) {
    const t0 = Date.now();
    try {
      await mongoose.connection.db.admin().ping();
      mongoDetails.latencyMs = Date.now() - t0;
      if (!dbCacheFresh) {
        const stats = await mongoose.connection.db.stats();
        cachedDbStats = {
          collections: stats.collections ?? null,
          objects: stats.objects ?? null,
          dataSizeMb: typeof stats.dataSize === 'number' ? Number((stats.dataSize / (1024 * 1024)).toFixed(2)) : null,
          storageSizeMb: typeof stats.storageSize === 'number' ? Number((stats.storageSize / (1024 * 1024)).toFixed(2)) : null,
          indexes: stats.indexes ?? null
        };
        cachedDbStatsAt = Date.now();
      }
      if (cachedDbStats) {
        Object.assign(mongoDetails, cachedDbStats);
      }
    } catch (err) {
      mongoDetails.status = 'degraded';
      mongoDetails.error = err.message;
    }
  }

  const extCacheFresh = !forceRefresh && cachedExtProviders && (Date.now() - cachedExtProvidersAt) < EXT_SUBPROBE_CACHE_TTL_MS;

  let cloudinaryDetails;
  let brevoDetails;
  let jobsDetails;
  let institutesDetails;
  let androidDeviceCount;

  if (extCacheFresh) {
    ({ cloudinaryDetails, brevoDetails, jobsDetails, institutesDetails, androidDeviceCount } = cachedExtProviders);
  } else {
    // Cloudinary check
    const hasCloudinary = Boolean(
      process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET
    );
    cloudinaryDetails = {
      configured: hasCloudinary,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME ? `${process.env.CLOUDINARY_CLOUD_NAME.slice(0, 4)}***` : null,
      status: hasCloudinary ? 'healthy' : 'unconfigured',
      latencyMs: null,
      error: null
    };
    if (hasCloudinary) {
      const c0 = Date.now();
      try {
        const cloudinary = require('cloudinary').v2;
        cloudinary.config({
          cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
          api_key: process.env.CLOUDINARY_API_KEY,
          api_secret: process.env.CLOUDINARY_API_SECRET
        });
        await cloudinary.api.ping();
        cloudinaryDetails.latencyMs = Date.now() - c0;
      } catch (err) {
        cloudinaryDetails.status = 'degraded';
        cloudinaryDetails.error = err.message;
      }
    }

    // Brevo Email API / SMTP Relay check
    const brevoApiKey = process.env.BREVO_API_KEY || '';
    const brevoSmtpKey = process.env.BREVO_SMTP_KEY || (brevoApiKey.startsWith('xsmtpsib-') ? brevoApiKey : '');
    const senderRaw = process.env.EMAIL_USER || '';
    const maskedSender = senderRaw.includes('@')
      ? `${senderRaw.slice(0, 3)}***@${senderRaw.split('@')[1]}`
      : null;
    const brevoConfigured = Boolean(brevoApiKey || brevoSmtpKey || process.env.EMAIL_HOST);
    brevoDetails = {
      configured: brevoConfigured,
      mode: brevoSmtpKey ? 'Brevo SMTP Relay' : brevoApiKey ? 'Brevo HTTPS API' : process.env.EMAIL_HOST ? 'Custom SMTP' : 'Simulated / Unset',
      sender: maskedSender,
      status: brevoConfigured ? 'healthy' : 'unconfigured',
      latencyMs: null,
      creditsRemaining: null,
      error: null
    };
    if (brevoApiKey && !brevoApiKey.startsWith('xsmtpsib-')) {
      const b0 = Date.now();
      try {
        const resp = await axios.get('https://api.brevo.com/v3/account', {
          headers: { 'api-key': brevoApiKey, Accept: 'application/json' },
          timeout: 3500,
          validateStatus: () => true
        });
        brevoDetails.latencyMs = Date.now() - b0;
        if (resp.status === 200 && resp.data) {
          brevoDetails.status = 'healthy';
          const emailPlan = Array.isArray(resp.data.plan) ? resp.data.plan.find(p => p.credits !== undefined) : null;
          brevoDetails.creditsRemaining = emailPlan?.credits ?? null;
        } else {
          brevoDetails.status = 'degraded';
          brevoDetails.error = `HTTP ${resp.status}`;
        }
      } catch (err) {
        brevoDetails.status = 'degraded';
        brevoDetails.error = err.message;
      }
    }

    // External Jobs Feed (Remotive) + Internal Jobs count
    jobsDetails = {
      provider: 'Remotive Remote Jobs API',
      status: 'healthy',
      latencyMs: null,
      internalJobsCount: null,
      externalFeedStatus: null,
      error: null
    };
    const [internalJobsRes, remotiveRes, collegesCacheRes, registeredCollegesRes, androidDevicesRes] = await Promise.allSettled([
      mongoState === 1 ? require('../models/Job').countDocuments() : Promise.resolve(null),
      (async () => {
        const j0 = Date.now();
        const r = await axios.get('https://remotive.com/api/remote-jobs?limit=1', {
          timeout: 3500,
          validateStatus: () => true
        });
        return { status: r.status, latencyMs: Date.now() - j0, total: r.data?.['job-count'] ?? null };
      })(),
      cache.get('indian_colleges_list'),
      mongoState === 1 ? require('../models/User').countDocuments({ role: 'college' }) : Promise.resolve(null),
      mongoState === 1 ? require('../models/NotificationDevice').countDocuments({ platform: 'android' }) : Promise.resolve(null)
    ]);

    if (internalJobsRes.status === 'fulfilled') {
      jobsDetails.internalJobsCount = internalJobsRes.value;
    }
    if (remotiveRes.status === 'fulfilled') {
      jobsDetails.latencyMs = remotiveRes.value.latencyMs;
      jobsDetails.externalFeedStatus = remotiveRes.value.status;
      jobsDetails.remoteJobsAvailable = remotiveRes.value.total;
      if (remotiveRes.value.status >= 400) {
        jobsDetails.status = 'degraded';
        jobsDetails.error = `HTTP ${remotiveRes.value.status}`;
      }
    } else {
      jobsDetails.status = 'degraded';
      jobsDetails.error = remotiveRes.reason?.message || 'Remotive unreachable';
    }

    const collegesCount = (collegesCacheRes.status === 'fulfilled' && Array.isArray(collegesCacheRes.value))
      ? collegesCacheRes.value.length
      : null;
    const registeredColleges = registeredCollegesRes.status === 'fulfilled' ? registeredCollegesRes.value : null;
    institutesDetails = {
      status: 'healthy',
      datasetCachedCount: collegesCount,
      registeredCollegeAccounts: registeredColleges,
      source: 'GitHub Colleges Dataset + Local Cache'
    };

    androidDeviceCount = androidDevicesRes.status === 'fulfilled' ? androidDevicesRes.value : null;

    if (process.env.NODE_ENV !== 'test') {
      cachedExtProviders = { cloudinaryDetails, brevoDetails, jobsDetails, institutesDetails, androidDeviceCount };
      cachedExtProvidersAt = Date.now();
    }
  }

  // Google OAuth / Calendar + Firebase FCM summary
  const hasGoogleOAuth = Boolean(
    (process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_CALENDAR_CLIENT_ID) &&
    (process.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CALENDAR_CLIENT_SECRET)
  );
  const hasFcm = Boolean(
    process.env.FIREBASE_PROJECT_ID || process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  );

  // AI Providers (sanitized configuration & circuit-breaker state; zero API keys)
  let aiProviders = null;
  try {
    const aiHelper = require('../utils/aiHelper');
    if (typeof aiHelper.getProviderHealthSnapshot === 'function') {
      const snap = aiHelper.getProviderHealthSnapshot();
      const configuredCount = Object.values(snap.providers || {}).filter((p) => p.configured).length;
      const anyOpenCircuit = Object.values(snap.providers || {}).some((p) =>
        (p.models || []).some((m) => m.circuitOpen)
      );
      aiProviders = {
        status: configuredCount === 0 ? 'unconfigured' : anyOpenCircuit ? 'degraded' : 'healthy',
        configuredCount,
        providers: snap.providers || {}
      };
    } else {
      const providerEnvs = {
        groq: 'GROQ_API_KEY',
        gemini: 'GEMINI_API_KEY',
        cerebras: 'CEREBRAS_API_KEY',
        openrouter: 'OPENROUTER_API_KEY'
      };
      const providers = {};
      let configuredCount = 0;
      for (const [name, envVar] of Object.entries(providerEnvs)) {
        const configured = Boolean(process.env[envVar]?.trim());
        if (configured) configuredCount += 1;
        providers[name] = { configured, status: configured ? 'healthy' : 'unconfigured', models: [] };
      }
      aiProviders = {
        status: configuredCount === 0 ? 'unconfigured' : 'healthy',
        configuredCount,
        providers
      };
    }
  } catch {
    aiProviders = { status: 'unknown', configuredCount: 0, providers: {} };
  }

  const webrtcReadiness = typeof getWebRtcReadiness === 'function' ? getWebRtcReadiness() : null;

  return {
    mongodb: mongoDetails,
    cloudinary: cloudinaryDetails,
    brevo: brevoDetails,
    jobs: jobsDetails,
    institutes: institutesDetails,
    google: {
      configured: hasGoogleOAuth,
      status: hasGoogleOAuth ? 'healthy' : 'unconfigured',
      calendarSyncEnabled: hasGoogleOAuth
    },
    firebase: {
      configured: hasFcm,
      status: hasFcm ? 'healthy' : 'unconfigured',
      registeredAndroidDevices: androidDeviceCount
    },
    aiProviders,
    webrtcTurn: webrtcReadiness?.turn || { configured: false, status: 'unknown' },
    livekitSfu: webrtcReadiness?.livekit || { configured: false, status: 'unknown' }
  };
}

async function runFreshFleetProbe({ currentHost = null, protocol = 'https', forceRefresh = false } = {}) {
  const { backends, frontendUrl } = resolveFleetConfig();
  const currentHostUrl = currentHost ? `${protocol}://${currentHost}` : null;

  const [backendResults, frontendResult, localRedis, sharedCoordRedis, externals] = await Promise.all([
    Promise.all(backends.map(node => probeBackendNode(node, currentHostUrl))),
    probeFrontendServer(frontendUrl),
    cache.getDiagnostics().catch(err => ({
      mode: 'unknown',
      connected: false,
      status: 'failing',
      lastError: err.message
    })),
    coordinationRedis.getDiagnostics().catch(err => ({
      mode: 'unknown',
      sharedConfigured: Boolean(process.env.SOCKET_REDIS_URL),
      crossInstanceCoordinated: false,
      connected: false,
      status: 'failing',
      lastError: err.message
    })),
    probeExternalServices({ forceRefresh }).catch(() => null)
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

  const singleInstanceMode = process.env.SINGLE_INSTANCE_MODE === 'true';

  function classifyService(status, { optional = false } = {}) {
    const s = String(status || 'unknown').toLowerCase();
    if (s === 'healthy' || s === 'operational') return 'operational';
    if (s === 'unconfigured') return 'unconfigured';
    if (s === 'unknown') return 'unknown';
    if (s === 'stale') return 'stale';
    if (s === 'degraded' || s === 'warning') return optional ? 'warning' : 'degraded';
    if (s === 'down' || s === 'failing' || s === 'critical') return optional ? 'warning' : 'critical';
    return 'unknown';
  }

  const classifications = {
    backends: classifyService(backendsDown === backends.length ? 'down' : (backendsDown > 0 || backendsDegraded > 0 ? 'degraded' : 'healthy')),
    mongodb: classifyService(externals?.mongodb?.status),
    redis: classifyService(localRedis?.status, { optional: singleInstanceMode || localRedis?.mode === 'memory-fallback' }),
    coordinationRedis: classifyService(sharedCoordRedis?.status, { optional: singleInstanceMode || !sharedCoordRedis?.sharedConfigured }),
    brevo: classifyService(externals?.brevo?.status, { optional: true }),
    firebase: classifyService(externals?.firebase?.status, { optional: true }),
    cloudinary: classifyService(externals?.cloudinary?.status, { optional: true }),
    aiProviders: classifyService(externals?.aiProviders?.status, { optional: true }),
    livekitSfu: classifyService(externals?.livekitSfu?.status, { optional: true }),
    webrtcTurn: classifyService(externals?.webrtcTurn?.status, { optional: true })
  };

  const classificationList = Object.values(classifications);
  const operationalCount = classificationList.filter(c => c === 'operational').length;
  const warningCount = classificationList.filter(c => c === 'warning' || c === 'unconfigured' || c === 'degraded').length;
  const criticalCount = classificationList.filter(c => c === 'critical').length;
  const unknownCount = classificationList.filter(c => c === 'unknown').length;

  let overallStatus = 'operational';
  if (backendsHealthy === 0 || externals?.mongodb?.status === 'down' || classifications.mongodb === 'critical') {
    overallStatus = 'critical_outage';
  } else if (
    backendsDown > 0 ||
    backendsDegraded > 0 ||
    frontendResult.status === 'down' ||
    classifications.redis === 'critical' ||
    classifications.coordinationRedis === 'critical' ||
    classifications.coordinationRedis === 'degraded'
  ) {
    overallStatus = 'degraded';
  }

  const nowIso = new Date().toISOString();
  lastSuccessfulCheckAt = nowIso;

  return {
    timestamp: nowIso,
    lastSuccessfulCheck: lastSuccessfulCheckAt,
    stale: false,
    cacheAgeSeconds: 0,
    singleInstanceMode,
    classifications,
    summary: {
      overallStatus,
      backendsHealthy,
      backendsDegraded,
      backendsDown,
      backendsTotal: backendResults.length,
      frontendStatus: frontendResult.status,
      redisHealthyNodes: redisHealthyCount,
      redisFallbackNodes: redisFallbackCount,
      fleetAvgLatencyMs,
      operationalCount,
      warningCount,
      criticalCount,
      unknownCount
    },
    backends: backendResults,
    redis: {
      localNode: localRedis,
      coordinationNode: sharedCoordRedis,
      nodes: redisNodes
    },
    frontend: frontendResult,
    externals
  };
}

async function getFleetHealth({ currentHost = null, protocol = 'https', forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedFleetResult && now - cachedFleetAt < FLEET_CACHE_TTL_MS) {
    const ageMs = now - cachedFleetAt;
    return {
      ...cachedFleetResult,
      cacheAgeSeconds: Math.round(ageMs / 1000),
      stale: ageMs > STALE_THRESHOLD_MS,
      fromCache: true
    };
  }

  if (inFlightFleetPromise) {
    return inFlightFleetPromise;
  }

  inFlightFleetPromise = runFreshFleetProbe({ currentHost, protocol, forceRefresh })
    .then((res) => {
      cachedFleetResult = res;
      cachedFleetAt = Date.now();
      return res;
    })
    .catch((err) => {
      if (cachedFleetResult) {
        const ageMs = Date.now() - cachedFleetAt;
        return {
          ...cachedFleetResult,
          cacheAgeSeconds: Math.round(ageMs / 1000),
          stale: true,
          staleReason: err?.message || 'Fresh probe failed',
          fromCache: true
        };
      }
      throw err;
    })
    .finally(() => {
      inFlightFleetPromise = null;
    });

  return inFlightFleetPromise;
}

module.exports = {
  getFleetHealth,
  resolveFleetConfig,
  buildLocalHealthSnapshot
};
