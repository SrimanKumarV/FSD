const { createClient } = require('redis');
const crypto = require('crypto');
const cache = require('./cache');

const RELEASE_LOCK_LUA = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
  else
    return 0
  end
`;

function normalizeRedisUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return { url: '', valid: false, readOnlyUser: false, error: null };
  }
  let cleaned = rawUrl.trim();
  if (!cleaned) {
    return { url: '', valid: false, readOnlyUser: false, error: null };
  }

  // Strip accidental copy-pasted env assignment wrappers (e.g., REDIS_URL="rediss://...")
  cleaned = cleaned.replace(/^(?:SOCKET_REDIS_URL|REDIS_URL)\s*=\s*/i, '').trim();
  if ((cleaned.startsWith('"') && cleaned.endsWith('"')) || (cleaned.startsWith("'") && cleaned.endsWith("'"))) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  try {
    const parsed = new URL(cleaned);
    if (!['redis:', 'rediss:'].includes(parsed.protocol)) {
      return {
        url: '',
        valid: false,
        readOnlyUser: false,
        error: 'Invalid Redis URL protocol (expected redis:// or rediss://)'
      };
    }
    const readOnlyUser = Boolean(parsed.username && parsed.username.toLowerCase().endsWith('_ro'));
    return { url: cleaned, valid: true, readOnlyUser, error: null };
  } catch {
    return {
      url: '',
      valid: false,
      readOnlyUser: false,
      error: 'Invalid Redis URL format (expected redis:// or rediss:// without wrapping assignment or quotes)'
    };
  }
}

const INSTANCE_PRESENCE_HASH = 'active_users_instances';
const LEGACY_PRESENCE_HASH = 'active_users';

function createCoordinationManager(options = {}) {
  const rawConfiguredUrl = typeof options.url === 'string'
    ? options.url.trim()
    : (process.env.SOCKET_REDIS_URL ? process.env.SOCKET_REDIS_URL.trim() : '');
  const parsedUrl = normalizeRedisUrl(rawConfiguredUrl);
  const configuredUrl = parsedUrl.valid ? parsedUrl.url : '';
  const fallbackCache = options.fallbackCache || cache;
  const skipAutoConnect = Boolean(options.skipAutoConnect ?? (process.env.NODE_ENV === 'test' && !options.url));
  const instanceId = String(options.instanceId || process.env.RENDER_INSTANCE_ID || process.env.RENDER_SERVICE_NAME || crypto.randomBytes(6).toString('hex'));
  const presenceTtlSeconds = Math.max(15, Math.min(3600, Number(options.presenceTtlSeconds) || 120));

  const sharedConfigured = Boolean(rawConfiguredUrl);
  const hasLocalRedis = Boolean(process.env.NODE_ENV === 'production' || process.env.REDIS_URL);
  const mode = sharedConfigured
    ? 'shared-redis'
    : (hasLocalRedis ? 'local-redis-fallback' : 'memory-fallback');

  const localPresenceFallback = new Map();
  const localClaimFallback = new Map();
  let adapterAttached = false;
  let presenceHeartbeatTimer = null;

  const state = {
    connected: false,
    reconnecting: false,
    reconnectAttempts: 0,
    lastConnectedAt: null,
    lastDisconnectedAt: null,
    lastError: parsedUrl.error || (parsedUrl.readOnlyUser
      ? 'Configured Redis user appears read-only (_ro); Socket.IO pub/sub and locks require read-write credentials'
      : null),
    metrics: {
      locksAcquired: 0,
      locksRejected: 0,
      dedupClaims: 0,
      dedupHits: 0,
      errors: 0
    },
    adapter: {
      mode: 'in-memory-fallback',
      connected: false,
      reconnecting: false,
      lastConnectedAt: null,
      lastError: null
    }
  };

  let coordClient = null;
  let pubClient = null;
  let subClient = null;

  if (sharedConfigured && !parsedUrl.valid && !options.injectedClient) {
    console.warn(`[CoordinationRedis] Invalid SOCKET_REDIS_URL ignored (safe fallback active): ${parsedUrl.error}`);
  } else if (sharedConfigured) {
    if (parsedUrl.readOnlyUser) {
      console.warn('[CoordinationRedis] WARNING: SOCKET_REDIS_URL uses a read-only (_ro) credential; pub/sub, presence writes, and distributed locks will fail with NOPERM. Use the standard read-write Upstash/Redis URL.');
    }
    try {
      coordClient = options.injectedClient || createClient({
        url: configuredUrl,
        socket: {
          reconnectStrategy: (retries) => {
            state.reconnecting = true;
            state.reconnectAttempts = retries + 1;
            return Math.min(5000, Math.max(250, retries * 400));
          }
        }
      });

      coordClient.on?.('connect', () => {
        state.reconnecting = false;
      });
      coordClient.on?.('ready', () => {
        state.connected = true;
        state.reconnecting = false;
        state.reconnectAttempts = 0;
        state.lastConnectedAt = new Date().toISOString();
        if (!parsedUrl.readOnlyUser) state.lastError = null;
        console.log('[CoordinationRedis] Shared coordination Redis ready');
      });
      coordClient.on?.('reconnecting', () => {
        state.connected = false;
        state.reconnecting = true;
        state.lastDisconnectedAt = state.lastDisconnectedAt || new Date().toISOString();
      });
      coordClient.on?.('end', () => {
        state.connected = false;
        state.reconnecting = false;
        state.lastDisconnectedAt = new Date().toISOString();
      });
      coordClient.on?.('error', (err) => {
        state.connected = false;
        state.lastError = err?.message || 'Coordination Redis error';
        state.metrics.errors++;
        console.warn('[CoordinationRedis] Client error:', state.lastError);
      });

      if (!skipAutoConnect && typeof coordClient.connect === 'function' && !coordClient.isOpen && !coordClient.isReady) {
        coordClient.connect().catch((err) => {
          state.connected = false;
          state.lastError = err?.message || 'Initial coordination Redis connect failed';
          console.warn('[CoordinationRedis] Initial connect failed (using safe local fallback until recovery):', state.lastError);
        });
      }
    } catch (initErr) {
      coordClient = null;
      state.connected = false;
      state.lastError = 'Failed to initialize SOCKET_REDIS_URL client safely';
      console.warn('[CoordinationRedis] Client initialization error (safe fallback active):', initErr?.message || initErr);
    }
  } else {
    console.warn(
      `[CoordinationRedis] NOTICE: SOCKET_REDIS_URL is not configured (${mode}). Cross-instance Socket.IO, presence, and cron coordination across separate backends are NOT active.`
    );
  }

  function getActiveRedisClient() {
    if (sharedConfigured && coordClient) {
      return coordClient;
    }
    if (hasLocalRedis && fallbackCache?.client) {
      return fallbackCache.client;
    }
    return null;
  }

  function isClientReady(c) {
    return Boolean(c && (c.isReady || c.connected === true));
  }

  function setAdapterStatus(partial = {}) {
    state.adapter = { ...state.adapter, ...partial };
  }

  async function initSocketAdapter(io, createAdapterFn) {
    if (adapterAttached) {
      return {
        connected: Boolean(state.adapter.connected),
        mode: state.adapter.mode,
        crossInstanceCoordinated: Boolean(sharedConfigured && state.adapter.connected)
      };
    }

    const adapterTargetClient = sharedConfigured
      ? coordClient
      : (hasLocalRedis ? fallbackCache.client : null);

    if (!adapterTargetClient || typeof adapterTargetClient.duplicate !== 'function') {
      setAdapterStatus({
        mode: 'in-memory-fallback',
        connected: false,
        reconnecting: false
      });
      return { connected: false, mode: 'in-memory-fallback', crossInstanceCoordinated: false };
    }

    try {
      pubClient = adapterTargetClient.duplicate();
      subClient = adapterTargetClient.duplicate();

      const markPubSubError = (role) => (err) => {
        const msg = err?.message || `${role} Redis error`;
        state.adapter.connected = false;
        state.adapter.lastError = msg;
        console.warn(`[SocketAdapter:${role}]`, msg);
      };
      const markPubSubReconnecting = () => {
        state.adapter.connected = false;
        state.adapter.reconnecting = true;
      };
      const markPubSubReady = () => {
        if (isClientReady(pubClient) && isClientReady(subClient)) {
          state.adapter.mode = 'redis-adapter';
          state.adapter.connected = true;
          state.adapter.reconnecting = false;
          state.adapter.lastConnectedAt = new Date().toISOString();
          state.adapter.lastError = null;
        }
      };

      pubClient.on?.('error', markPubSubError('Pub'));
      subClient.on?.('error', markPubSubError('Sub'));
      pubClient.on?.('reconnecting', markPubSubReconnecting);
      subClient.on?.('reconnecting', markPubSubReconnecting);
      pubClient.on?.('ready', markPubSubReady);
      subClient.on?.('ready', markPubSubReady);

      const connectPromises = [];
      if (typeof pubClient.connect === 'function' && !pubClient.isOpen && !pubClient.isReady) {
        connectPromises.push(pubClient.connect());
      }
      if (typeof subClient.connect === 'function' && !subClient.isOpen && !subClient.isReady) {
        connectPromises.push(subClient.connect());
      }
      await Promise.all(connectPromises);

      io.adapter(createAdapterFn(pubClient, subClient));
      adapterAttached = true;
      setAdapterStatus({
        mode: 'redis-adapter',
        connected: true,
        reconnecting: false,
        lastConnectedAt: new Date().toISOString(),
        lastError: null
      });
      console.log(
        `[SocketAdapter] Connected via ${sharedConfigured ? 'shared SOCKET_REDIS_URL' : 'local REDIS_URL (single-node only)'}`
      );
      return {
        connected: true,
        mode: 'redis-adapter',
        crossInstanceCoordinated: sharedConfigured
      };
    } catch (err) {
      setAdapterStatus({
        mode: 'in-memory-fallback',
        connected: false,
        reconnecting: false,
        lastError: err?.message || 'Redis adapter connection error'
      });
      console.warn('[SocketAdapter] Falling back to in-memory adapter:', err?.message);
      return { connected: false, mode: 'in-memory-fallback', crossInstanceCoordinated: false, error: err?.message };
    }
  }

  function ensurePresenceHeartbeat() {
    if (presenceHeartbeatTimer || skipAutoConnect) return;
    const intervalMs = Math.max(5000, Math.floor((presenceTtlSeconds * 1000) / 3));
    presenceHeartbeatTimer = setInterval(async () => {
      if (localPresenceFallback.size === 0) return;
      const client = getActiveRedisClient();
      if (!isClientReady(client) || typeof client.hSet !== 'function') return;
      const expiresAtMs = Date.now() + presenceTtlSeconds * 1000;
      for (const [uid, data] of localPresenceFallback.entries()) {
        try {
          await client.hSet(
            INSTANCE_PRESENCE_HASH,
            `${uid}::${instanceId}`,
            JSON.stringify({ ...data, instanceId, expiresAtMs })
          );
        } catch { /* ignore transient heartbeat errors */ }
      }
    }, intervalMs);
    if (typeof presenceHeartbeatTimer.unref === 'function') {
      presenceHeartbeatTimer.unref();
    }
  }

  async function setActiveUser(userId, userData) {
    const uid = String(userId);
    const expiresAtMs = Date.now() + presenceTtlSeconds * 1000;
    const payload = { ...userData, userId: uid, instanceId, expiresAtMs };
    localPresenceFallback.set(uid, payload);
    ensurePresenceHeartbeat();

    const client = getActiveRedisClient();
    if (isClientReady(client) && typeof client.hSet === 'function') {
      try {
        await client.hSet(INSTANCE_PRESENCE_HASH, `${uid}::${instanceId}`, JSON.stringify(payload));
        await client.hSet(LEGACY_PRESENCE_HASH, uid, JSON.stringify({ ...userData, userId: uid }));
      } catch (err) {
        state.metrics.errors++;
        state.lastError = err?.message;
      }
    }
  }

  async function removeActiveUser(userId) {
    const uid = String(userId);
    localPresenceFallback.delete(uid);
    const client = getActiveRedisClient();
    if (isClientReady(client) && typeof client.hDel === 'function') {
      try {
        await client.hDel(INSTANCE_PRESENCE_HASH, `${uid}::${instanceId}`);
        let remainingLiveForUser = false;
        if (typeof client.hGetAll === 'function') {
          const allSessions = await client.hGetAll(INSTANCE_PRESENCE_HASH);
          const now = Date.now();
          for (const [field, raw] of Object.entries(allSessions || {})) {
            if (!field.startsWith(`${uid}::`)) continue;
            try {
              const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
              if (parsed?.expiresAtMs && parsed.expiresAtMs > now) {
                remainingLiveForUser = true;
                break;
              }
              await client.hDel(INSTANCE_PRESENCE_HASH, field);
            } catch {
              await client.hDel(INSTANCE_PRESENCE_HASH, field);
            }
          }
        }
        if (!remainingLiveForUser) {
          await client.hDel(LEGACY_PRESENCE_HASH, uid);
        }
      } catch (err) {
        state.metrics.errors++;
        state.lastError = err?.message;
      }
    }
  }

  async function getActiveUsers() {
    const client = getActiveRedisClient();
    if (isClientReady(client) && typeof client.hGetAll === 'function') {
      try {
        const instanceSessions = await client.hGetAll(INSTANCE_PRESENCE_HASH);
        const now = Date.now();
        const deduped = new Map();

        for (const [field, raw] of Object.entries(instanceSessions || {})) {
          try {
            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (!parsed?.userId) continue;
            if (parsed.expiresAtMs && parsed.expiresAtMs <= now) {
              if (typeof client.hDel === 'function') {
                client.hDel(INSTANCE_PRESENCE_HASH, field).catch(() => {});
              }
              continue;
            }
            const uid = String(parsed.userId);
            const prev = deduped.get(uid);
            if (!prev || (parsed.expiresAtMs || 0) > (prev.expiresAtMs || 0)) {
              deduped.set(uid, parsed);
            }
          } catch { /* skip corrupt entry */ }
        }

        if (deduped.size > 0) {
          return Array.from(deduped.values());
        }

        const usersHash = await client.hGetAll(LEGACY_PRESENCE_HASH);
        return Object.values(usersHash || {}).map((raw) => {
          try {
            return typeof raw === 'string' ? JSON.parse(raw) : raw;
          } catch {
            return null;
          }
        }).filter(Boolean);
      } catch (err) {
        state.metrics.errors++;
        state.lastError = err?.message;
      }
    }
    const now = Date.now();
    return Array.from(localPresenceFallback.values()).filter(u => !u.expiresAtMs || u.expiresAtMs > now);
  }

  async function getActiveUsersCount() {
    const list = await getActiveUsers();
    return list.length;
  }

  async function isUserActive(userId) {
    const uid = String(userId);
    const list = await getActiveUsers();
    return list.some(u => String(u.userId) === uid);
  }

  function localSetNX(key, value, ttlSeconds) {
    const now = Date.now();
    const existing = localClaimFallback.get(key);
    if (existing && (!existing.expiresAt || existing.expiresAt > now)) {
      return false;
    }
    localClaimFallback.set(key, {
      value: JSON.stringify(value),
      expiresAt: ttlSeconds ? now + ttlSeconds * 1000 : null
    });
    return true;
  }

  async function setNX(key, value, ttlSeconds = 60) {
    if (!sharedConfigured && !hasLocalRedis) {
      const ok = await fallbackCache.setNX(key, value, ttlSeconds);
      if (ok) state.metrics.dedupClaims++;
      else state.metrics.dedupHits++;
      return ok;
    }
    const client = getActiveRedisClient();
    if (isClientReady(client) && typeof client.set === 'function') {
      try {
        const result = await client.set(key, JSON.stringify(value), {
          NX: true,
          EX: ttlSeconds
        });
        const ok = result === 'OK';
        if (ok) state.metrics.dedupClaims++;
        else state.metrics.dedupHits++;
        return ok;
      } catch (err) {
        state.metrics.errors++;
        state.lastError = err?.message;
        console.warn(`[CoordinationRedis] setNX error on ${key}, falling back to local claim:`, err.message);
      }
    }
    // Fail-open with per-node memory claim during brief Redis outage so user notifications are not silently dropped
    const fallbackOk = localSetNX(key, value, ttlSeconds);
    if (fallbackOk) state.metrics.dedupClaims++;
    else state.metrics.dedupHits++;
    return fallbackOk;
  }

  async function acquireLock(lockKey, ttlSeconds = 60, customValue = null) {
    const lockValue = customValue || `${process.pid}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    if (!sharedConfigured) {
      return fallbackCache.acquireLock(lockKey, ttlSeconds, lockValue);
    }
    const client = getActiveRedisClient();
    if (!isClientReady(client) || typeof client.set !== 'function') {
      state.metrics.locksRejected++;
      return { acquired: false, lockValue: null, unavailable: true };
    }
    try {
      const result = await client.set(lockKey, JSON.stringify(lockValue), {
        NX: true,
        EX: ttlSeconds
      });
      const acquired = result === 'OK';
      if (acquired) state.metrics.locksAcquired++;
      else state.metrics.locksRejected++;
      return { acquired, lockValue: acquired ? lockValue : null };
    } catch (err) {
      state.metrics.errors++;
      state.lastError = err?.message;
      state.metrics.locksRejected++;
      return { acquired: false, lockValue: null, error: err?.message };
    }
  }

  async function releaseLock(lockKey, lockValue) {
    if (!lockValue) return false;
    if (!sharedConfigured) {
      return fallbackCache.releaseLock(lockKey, lockValue);
    }
    const client = getActiveRedisClient();
    if (!isClientReady(client) || typeof client.eval !== 'function') {
      return false;
    }
    try {
      const result = await client.eval(RELEASE_LOCK_LUA, {
        keys: [lockKey],
        arguments: [JSON.stringify(lockValue)]
      });
      return result === 1;
    } catch (err) {
      state.metrics.errors++;
      state.lastError = err?.message;
      return false;
    }
  }

  async function getDiagnostics() {
    if (!sharedConfigured) {
      const localDiag = typeof fallbackCache.getDiagnostics === 'function'
        ? await fallbackCache.getDiagnostics().catch(() => null)
        : null;
      return {
        mode,
        sharedConfigured: false,
        crossInstanceCoordinated: false,
        connected: Boolean(localDiag?.connected),
        status: hasLocalRedis ? (localDiag?.status === 'failing' ? 'degraded' : 'single-node-only') : 'memory-fallback',
        reconnecting: false,
        reconnectAttempts: 0,
        latencyMs: localDiag?.latencyMs ?? null,
        activeUsersCount: localPresenceFallback.size,
        lastConnectedAt: null,
        lastDisconnectedAt: null,
        lastError: state.lastError,
        metrics: { ...state.metrics },
        adapter: {
          ...state.adapter,
          crossInstanceCoordinated: false
        }
      };
    }

    const ready = isClientReady(coordClient);
    let pingOk = false;
    let latencyMs = null;
    let activeUsersCount = localPresenceFallback.size;
    let lastError = state.lastError;

    if (ready && typeof coordClient.ping === 'function') {
      const started = Date.now();
      try {
        const pong = await coordClient.ping();
        latencyMs = Date.now() - started;
        pingOk = pong === 'PONG' || Boolean(pong);
        activeUsersCount = await getActiveUsersCount();
      } catch (err) {
        latencyMs = Date.now() - started;
        lastError = err?.message || 'Coordination Redis ping failed';
        state.metrics.errors++;
      }
    }

    const adapterConnected = Boolean(state.adapter.connected && pingOk);
    return {
      mode: 'shared-redis',
      sharedConfigured: true,
      crossInstanceCoordinated: pingOk && adapterConnected,
      connected: pingOk,
      status: pingOk ? (adapterConnected ? 'healthy' : 'degraded') : 'failing',
      reconnecting: state.reconnecting,
      reconnectAttempts: state.reconnectAttempts,
      latencyMs,
      activeUsersCount,
      lastConnectedAt: state.lastConnectedAt,
      lastDisconnectedAt: state.lastDisconnectedAt,
      lastError,
      metrics: { ...state.metrics },
      adapter: {
        ...state.adapter,
        connected: adapterConnected,
        crossInstanceCoordinated: adapterConnected
      }
    };
  }

  async function shutdown() {
    if (presenceHeartbeatTimer) {
      clearInterval(presenceHeartbeatTimer);
      presenceHeartbeatTimer = null;
    }
    adapterAttached = false;
    const clients = [pubClient, subClient, sharedConfigured ? coordClient : null].filter(Boolean);
    await Promise.all(clients.map(async (c) => {
      try {
        if (typeof c.quit === 'function' && (c.isOpen || c.isReady)) {
          await c.quit();
        }
      } catch { /* ignore shutdown errors */ }
    }));
  }

  return {
    mode,
    sharedConfigured,
    isCrossInstanceCoordinated: () => Boolean(sharedConfigured && isClientReady(coordClient) && state.adapter.connected),
    isReady: () => isClientReady(getActiveRedisClient()),
    getClient: getActiveRedisClient,
    initSocketAdapter,
    setAdapterStatus,
    setActiveUser,
    removeActiveUser,
    getActiveUsers,
    getActiveUsersCount,
    isUserActive,
    setNX,
    acquireLock,
    releaseLock,
    getDiagnostics,
    shutdown
  };
}

const defaultManager = createCoordinationManager();

module.exports = defaultManager;
module.exports.createCoordinationManager = createCoordinationManager;
module.exports.normalizeRedisUrl = normalizeRedisUrl;
