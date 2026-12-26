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
  const presenceTtlSeconds = Math.max(15, Math.min(3600, Number(options.presenceTtlSeconds) || Number(process.env.PRESENCE_TTL_SECONDS) || 180));

  const sharedConfigured = Boolean(rawConfiguredUrl);
  const hasLocalRedis = Boolean(process.env.NODE_ENV === 'production' || process.env.REDIS_URL);
  const mode = sharedConfigured
    ? 'shared-redis'
    : (hasLocalRedis ? 'local-redis-fallback' : 'memory-fallback');

  const localPresenceFallback = new Map();
  const localSessions = new Map(); // `${uid}::${sessionId}` -> payload
  const localClaimFallback = new Map();
  let adapterAttached = false;
  let presenceHeartbeatTimer = null;

  const state = {
    connected: false,
    reconnecting: false,
    reconnectAttempts: 0,
    writeHealthy: null,
    permissionDenied: false,
    lastConnectedAt: null,
    lastDisconnectedAt: null,
    lastError: parsedUrl.error || (parsedUrl.readOnlyUser
      ? 'NOPERM: Configured Redis user appears read-only (_ro); Socket.IO pub/sub and presence writes require read-write credentials'
      : null),
    metrics: {
      locksAcquired: 0,
      locksRejected: 0,
      dedupClaims: 0,
      dedupHits: 0,
      errors: 0,
      permissionErrors: 0
    },
    adapter: {
      mode: 'in-memory-fallback',
      connected: false,
      writable: false,
      reconnecting: false,
      lastConnectedAt: null,
      lastError: null
    }
  };
  if (parsedUrl.readOnlyUser) {
    state.writeHealthy = false;
    state.permissionDenied = true;
  }

  let coordClient = null;
  let ownsCoordClient = false;
  let pubClient = null;
  let subClient = null;

  if (sharedConfigured && !parsedUrl.valid && !options.injectedClient) {
    console.warn(`[CoordinationRedis] Invalid SOCKET_REDIS_URL ignored (safe fallback active): ${parsedUrl.error}`);
  } else if (sharedConfigured) {
    if (parsedUrl.readOnlyUser) {
      console.warn('[CoordinationRedis] WARNING: SOCKET_REDIS_URL uses a read-only (_ro) credential; pub/sub, presence writes, and distributed locks will fail with NOPERM. Use the standard read-write Upstash/Redis URL.');
    }
    try {
      const normalizedLocalCacheUrl = typeof process.env.REDIS_URL === 'string'
        ? normalizeRedisUrl(process.env.REDIS_URL).url
        : '';
      const canReuseCacheClient = Boolean(
        !options.injectedClient &&
        !options.url &&
        normalizedLocalCacheUrl &&
        configuredUrl === normalizedLocalCacheUrl &&
        fallbackCache?.client
      );

      coordClient = options.injectedClient || (canReuseCacheClient
        ? fallbackCache.client
        : createClient({
            url: configuredUrl,
            socket: {
              reconnectStrategy: (retries) => {
                state.reconnecting = true;
                state.reconnectAttempts = retries + 1;
                return Math.min(5000, Math.max(250, retries * 400));
              }
            }
          }));
      ownsCoordClient = !options.injectedClient && !canReuseCacheClient;

      if (isClientReady(coordClient)) {
        state.connected = true;
        state.lastConnectedAt = new Date().toISOString();
      }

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
        if (typeof flushLocalSessionsToRedis === 'function') {
          flushLocalSessionsToRedis(true).catch(() => {});
        }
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

      if (!skipAutoConnect && ownsCoordClient && typeof coordClient.connect === 'function' && !coordClient.isOpen && !coordClient.isReady) {
        coordClient.connect().catch((err) => {
          state.connected = false;
          state.lastError = err?.message || 'Initial coordination Redis connect failed';
          console.warn('[CoordinationRedis] Initial connect failed (using safe local fallback until recovery):', state.lastError);
        });
      }
    } catch (initErr) {
      coordClient = null;
      ownsCoordClient = false;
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

  function recordRedisWriteError(err, contextLabel = 'Redis write') {
    const msg = err?.message || `${contextLabel} failed`;
    state.metrics.errors++;
    state.lastError = msg;
    if (/NOPERM|READONLY/i.test(msg)) {
      state.writeHealthy = false;
      state.permissionDenied = true;
      state.metrics.permissionErrors++;
      state.adapter.writable = false;
      state.adapter.lastError = msg;
    }
  }

  async function verifyWriteCapability() {
    const client = getActiveRedisClient();
    if (!sharedConfigured || !isClientReady(client)) {
      return { ok: false, writable: false, reason: 'client_not_ready' };
    }
    if (typeof client.set !== 'function') {
      return { ok: true, writable: true };
    }
    const probeKey = `coord:probe:${instanceId}`;
    try {
      await client.set(probeKey, String(Date.now()), { EX: 20 });
      if (pubClient && isClientReady(pubClient) && typeof pubClient.publish === 'function') {
        await pubClient.publish(`coord:probe-ch:${instanceId}`, '1');
        state.adapter.writable = true;
      } else if (!pubClient) {
        state.adapter.writable = true;
      }
      state.writeHealthy = true;
      state.permissionDenied = false;
      return { ok: true, writable: true };
    } catch (err) {
      recordRedisWriteError(err, 'verifyWriteCapability');
      return { ok: false, writable: false, reason: err?.message || 'write_failed' };
    }
  }

  async function initSocketAdapter(io, createAdapterFn) {
    if (adapterAttached) {
      return {
        connected: Boolean(state.adapter.connected),
        writable: Boolean(state.adapter.writable && !state.permissionDenied),
        mode: state.adapter.mode,
        crossInstanceCoordinated: Boolean(sharedConfigured && state.adapter.connected && state.writeHealthy !== false && !state.permissionDenied)
      };
    }

    const adapterTargetClient = sharedConfigured
      ? coordClient
      : (hasLocalRedis ? fallbackCache.client : null);

    if (!adapterTargetClient || typeof adapterTargetClient.duplicate !== 'function') {
      setAdapterStatus({
        mode: 'in-memory-fallback',
        connected: false,
        writable: false,
        reconnecting: false
      });
      return { connected: false, writable: false, mode: 'in-memory-fallback', crossInstanceCoordinated: false };
    }

    try {
      pubClient = adapterTargetClient.duplicate();
      subClient = adapterTargetClient.duplicate();

      const markPubSubError = (role) => (err) => {
        const msg = err?.message || `${role} Redis error`;
        state.adapter.connected = false;
        if (/NOPERM|READONLY/i.test(msg)) {
          state.writeHealthy = false;
          state.permissionDenied = true;
          state.adapter.writable = false;
        }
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
          state.adapter.writable = !state.permissionDenied && state.writeHealthy !== false;
          state.adapter.reconnecting = false;
          state.adapter.lastConnectedAt = new Date().toISOString();
          if (!state.permissionDenied) state.adapter.lastError = null;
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

      let writableOk = !state.permissionDenied;
      if (sharedConfigured && process.env.NODE_ENV !== 'test') {
        const probe = await verifyWriteCapability();
        writableOk = probe.writable;
      }

      setAdapterStatus({
        mode: 'redis-adapter',
        connected: true,
        writable: writableOk,
        reconnecting: false,
        lastConnectedAt: new Date().toISOString(),
        lastError: writableOk ? null : (state.lastError || 'Redis adapter write/publish unverified')
      });
      console.log(
        `[SocketAdapter] Attached via ${sharedConfigured ? 'shared SOCKET_REDIS_URL' : 'local REDIS_URL (single-node only)'} | writable=${writableOk}`
      );
      return {
        connected: true,
        writable: writableOk,
        mode: 'redis-adapter',
        crossInstanceCoordinated: Boolean(sharedConfigured && writableOk)
      };
    } catch (err) {
      setAdapterStatus({
        mode: 'in-memory-fallback',
        connected: false,
        writable: false,
        reconnecting: false,
        lastError: err?.message || 'Redis adapter connection error'
      });
      console.warn('[SocketAdapter] Falling back to in-memory adapter:', err?.message);
      return { connected: false, writable: false, mode: 'in-memory-fallback', crossInstanceCoordinated: false, error: err?.message };
    }
  }

  function rankAvailability(status) {
    if (status === 'in_call') return 3;
    if (status === 'online') return 2;
    if (status === 'away') return 1;
    return 0;
  }

  function aggregatePresenceEntries(entries) {
    const now = Date.now();
    const byUser = new Map();

    for (const parsed of entries) {
      if (!parsed?.userId) continue;
      if (parsed.expiresAtMs && parsed.expiresAtMs <= now) continue;
      const uid = String(parsed.userId);
      const status = parsed.availability || parsed.status || 'online';
      const existing = byUser.get(uid);
      if (!existing) {
        byUser.set(uid, {
          userId: uid,
          userName: parsed.userName,
          role: parsed.role,
          status,
          availability: status,
          lastSeen: parsed.lastSeen || new Date().toISOString(),
          activeSessions: 1,
          expiresAtMs: parsed.expiresAtMs || (now + presenceTtlSeconds * 1000)
        });
      } else {
        existing.activeSessions += 1;
        if (rankAvailability(status) > rankAvailability(existing.status)) {
          existing.status = status;
          existing.availability = status;
        }
        if (parsed.lastSeen && (!existing.lastSeen || parsed.lastSeen > existing.lastSeen)) {
          existing.lastSeen = parsed.lastSeen;
        }
        if ((parsed.expiresAtMs || 0) > (existing.expiresAtMs || 0)) {
          existing.expiresAtMs = parsed.expiresAtMs;
        }
      }
    }

    return Array.from(byUser.values());
  }

  async function flushLocalSessionsToRedis(force = true) {
    if (localSessions.size === 0) return { flushed: 0 };
    const client = getActiveRedisClient();
    if (!isClientReady(client) || typeof client.hSet !== 'function') {
      return { flushed: 0 };
    }
    const now = Date.now();
    const expiresAtMs = now + presenceTtlSeconds * 1000;
    const minRemainingMs = Math.floor((presenceTtlSeconds * 1000) * 0.55);
    let flushed = 0;
    for (const [sessionKey, data] of localSessions.entries()) {
      if (!force && data.expiresAtMs && (data.expiresAtMs - now) > minRemainingMs) {
        continue;
      }
      const refreshed = { ...data, expiresAtMs };
      localSessions.set(sessionKey, refreshed);
      try {
        await client.hSet(
          INSTANCE_PRESENCE_HASH,
          `${data.userId}::${instanceId}::${data.sessionId}`,
          JSON.stringify(refreshed)
        );
        flushed++;
      } catch (err) {
        recordRedisWriteError(err, 'flushLocalSessionsToRedis');
        break;
      }
    }
    if (flushed > 0) {
      state.writeHealthy = true;
    }
    return { flushed };
  }

  function ensurePresenceHeartbeat() {
    if (presenceHeartbeatTimer || skipAutoConnect) return;
    const intervalMs = Math.max(5000, Math.floor(presenceTtlSeconds * 550));
    presenceHeartbeatTimer = setInterval(async () => {
      if (localSessions.size === 0) return;
      await flushLocalSessionsToRedis(false);
    }, intervalMs);
    if (typeof presenceHeartbeatTimer.unref === 'function') {
      presenceHeartbeatTimer.unref();
    }
  }

  function computeLocalUserPresence(uid, extraEntries = []) {
    const now = Date.now();
    const entries = [...extraEntries];
    for (const entry of localSessions.values()) {
      if (entry.userId === uid && (!entry.expiresAtMs || entry.expiresAtMs > now)) {
        entries.push(entry);
      }
    }
    const aggregated = aggregatePresenceEntries(entries);
    return aggregated.find(u => String(u.userId) === uid) || null;
  }

  async function setActiveSession(userId, sessionId = 'default', userData = {}) {
    const uid = String(userId);
    const sid = String(sessionId || 'default');
    const expiresAtMs = Date.now() + presenceTtlSeconds * 1000;
    const availability = userData.availability || userData.status || 'online';
    const payload = {
      ...userData,
      userId: uid,
      sessionId: sid,
      instanceId,
      availability,
      lastSeen: userData.lastSeen || new Date().toISOString(),
      expiresAtMs
    };

    const hadLocalForUser = Array.from(localSessions.values()).some(s => s.userId === uid);
    localSessions.set(`${uid}::${sid}`, payload);
    localPresenceFallback.set(uid, payload);
    ensurePresenceHeartbeat();

    const client = getActiveRedisClient();
    let hadRemoteForUser = false;
    const remoteUserEntries = [];
    if (isClientReady(client) && typeof client.hSet === 'function') {
      try {
        if (!hadLocalForUser && typeof client.hGetAll === 'function') {
          const all = await client.hGetAll(INSTANCE_PRESENCE_HASH);
          const now = Date.now();
          for (const [k, raw] of Object.entries(all || {})) {
            if (!k.startsWith(`${uid}::`)) continue;
            try {
              const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
              if (p?.expiresAtMs > now) {
                hadRemoteForUser = true;
                remoteUserEntries.push(p);
              }
            } catch { /* ignore malformed */ }
          }
        }
        await client.hSet(INSTANCE_PRESENCE_HASH, `${uid}::${instanceId}::${sid}`, JSON.stringify(payload));
        state.writeHealthy = true;
      } catch (err) {
        recordRedisWriteError(err, 'setActiveSession');
      }
    }

    const userPresence = computeLocalUserPresence(uid, remoteUserEntries);
    return {
      becameOnline: !hadLocalForUser && !hadRemoteForUser,
      presence: userPresence || {
        userId: uid,
        status: availability,
        availability,
        lastSeen: payload.lastSeen,
        activeSessions: 1
      }
    };
  }

  async function setActiveUser(userId, userData = {}) {
    return setActiveSession(userId, userData.sessionId || 'default', userData);
  }

  async function heartbeatSession(userId, sessionId = null, availabilityHint = null) {
    const uid = String(userId);
    const explicitSid = sessionId && sessionId !== 'default' ? String(sessionId) : null;
    if (!explicitSid) return computeLocalUserPresence(uid);

    const sessionKey = `${uid}::${explicitSid}`;
    const existing = localSessions.get(sessionKey);
    if (!existing) {
      // Do not recreate a session that has already disconnected
      return null;
    }

    const nowIso = new Date().toISOString();
    const expiresAtMs = Date.now() + presenceTtlSeconds * 1000;
    const nextAvailability =
      existing.availability === 'in_call'
        ? 'in_call'
        : (availabilityHint === 'away' || availabilityHint === 'online'
            ? availabilityHint
            : existing.availability || 'online');

    const updated = {
      ...existing,
      availability: nextAvailability,
      lastSeen: nowIso,
      expiresAtMs
    };
    localSessions.set(sessionKey, updated);
    localPresenceFallback.set(uid, updated);

    const client = getActiveRedisClient();
    if (isClientReady(client) && typeof client.hSet === 'function') {
      try {
        await client.hSet(INSTANCE_PRESENCE_HASH, `${uid}::${instanceId}::${explicitSid}`, JSON.stringify(updated));
        state.writeHealthy = true;
      } catch (err) {
        recordRedisWriteError(err, 'heartbeatSession');
      }
    }

    return computeLocalUserPresence(uid);
  }

  async function updateSessionAvailability(userId, sessionId = null, availability = 'online') {
    const uid = String(userId);
    const explicitSid = sessionId && sessionId !== 'default' ? String(sessionId) : null;
    const client = getActiveRedisClient();
    const nowIso = new Date().toISOString();
    const nextExpiry = Date.now() + presenceTtlSeconds * 1000;

    if (!explicitSid) {
      // Update all existing active sessions for this user without ever creating a phantom 'default' session
      let updatedAny = false;
      for (const [key, entry] of localSessions.entries()) {
        if (entry.userId !== uid) continue;
        const previousAvailability = entry.availability !== 'in_call'
          ? entry.availability
          : (entry.previousAvailability || 'online');
        const updated = {
          ...entry,
          availability,
          ...(availability === 'in_call' ? { previousAvailability } : { previousAvailability: availability }),
          lastSeen: nowIso,
          expiresAtMs: nextExpiry
        };
        localSessions.set(key, updated);
        localPresenceFallback.set(uid, updated);
        updatedAny = true;
        if (isClientReady(client) && typeof client.hSet === 'function') {
          try {
            await client.hSet(INSTANCE_PRESENCE_HASH, `${uid}::${instanceId}::${entry.sessionId}`, JSON.stringify(updated));
            state.writeHealthy = true;
          } catch (err) {
            recordRedisWriteError(err, 'updateSessionAvailability');
          }
        }
      }
      if (isClientReady(client) && typeof client.hGetAll === 'function' && typeof client.hSet === 'function') {
        try {
          const allSessions = await client.hGetAll(INSTANCE_PRESENCE_HASH);
          const nowMs = Date.now();
          for (const [field, raw] of Object.entries(allSessions || {})) {
            if (!field.startsWith(`${uid}::`)) continue;
            try {
              const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
              if (!parsed || (parsed.expiresAtMs && parsed.expiresAtMs <= nowMs)) continue;
              const prevAvail = parsed.availability !== 'in_call'
                ? parsed.availability
                : (parsed.previousAvailability || 'online');
              const nextParsed = {
                ...parsed,
                availability,
                ...(availability === 'in_call' ? { previousAvailability: prevAvail } : { previousAvailability: availability }),
                lastSeen: nowIso,
                expiresAtMs: nextExpiry
              };
              await client.hSet(INSTANCE_PRESENCE_HASH, field, JSON.stringify(nextParsed));
              updatedAny = true;
            } catch { /* skip malformed entry */ }
          }
          if (updatedAny) state.writeHealthy = true;
        } catch (err) {
          recordRedisWriteError(err, 'updateSessionAvailability');
        }
      }
      return getUserPresence(uid);
    }

    const sessionKey = `${uid}::${explicitSid}`;
    const existing = localSessions.get(sessionKey);
    if (!existing) {
      // Do not recreate a session after the socket already disconnected
      return getUserPresence(uid);
    }

    const previousAvailability = existing.availability !== 'in_call'
      ? existing.availability
      : (existing.previousAvailability || 'online');

    const updated = {
      ...existing,
      userId: uid,
      sessionId: explicitSid,
      instanceId,
      availability,
      ...(availability === 'in_call' ? { previousAvailability } : { previousAvailability: availability }),
      lastSeen: nowIso,
      expiresAtMs: nextExpiry
    };
    localSessions.set(sessionKey, updated);
    localPresenceFallback.set(uid, updated);

    if (isClientReady(client) && typeof client.hSet === 'function') {
      try {
        await client.hSet(INSTANCE_PRESENCE_HASH, `${uid}::${instanceId}::${explicitSid}`, JSON.stringify(updated));
        state.writeHealthy = true;
      } catch (err) {
        recordRedisWriteError(err, 'updateSessionAvailability');
      }
    }
    return getUserPresence(uid);
  }

  async function restoreAvailabilityFromCall(userId, sessionId = null) {
    const uid = String(userId);
    const explicitSid = sessionId && sessionId !== 'default' ? String(sessionId) : null;
    const client = getActiveRedisClient();
    const nowIso = new Date().toISOString();
    const nextExpiry = Date.now() + presenceTtlSeconds * 1000;

    let restoredAny = false;
    for (const [key, entry] of localSessions.entries()) {
      if (entry.userId !== uid) continue;
      if (explicitSid && entry.sessionId !== explicitSid) continue;
      if (entry.availability !== 'in_call') continue;
      const targetAvail = entry.previousAvailability === 'away' ? 'away' : 'online';
      const updated = {
        ...entry,
        availability: targetAvail,
        lastSeen: nowIso,
        expiresAtMs: nextExpiry
      };
      localSessions.set(key, updated);
      localPresenceFallback.set(uid, updated);
      restoredAny = true;
      if (isClientReady(client) && typeof client.hSet === 'function') {
        try {
          await client.hSet(INSTANCE_PRESENCE_HASH, `${uid}::${instanceId}::${entry.sessionId}`, JSON.stringify(updated));
          state.writeHealthy = true;
        } catch (err) {
          recordRedisWriteError(err, 'restoreAvailabilityFromCall');
        }
      }
    }

    if (isClientReady(client) && typeof client.hGetAll === 'function' && typeof client.hSet === 'function') {
      try {
        const allSessions = await client.hGetAll(INSTANCE_PRESENCE_HASH);
        const nowMs = Date.now();
        for (const [field, raw] of Object.entries(allSessions || {})) {
          if (!field.startsWith(`${uid}::`)) continue;
          if (explicitSid && !field.endsWith(`::${explicitSid}`)) continue;
          try {
            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (!parsed || (parsed.expiresAtMs && parsed.expiresAtMs <= nowMs)) continue;
            if (parsed.availability !== 'in_call') continue;
            const targetAvail = parsed.previousAvailability === 'away' ? 'away' : 'online';
            const nextParsed = {
              ...parsed,
              availability: targetAvail,
              lastSeen: nowIso,
              expiresAtMs: nextExpiry
            };
            await client.hSet(INSTANCE_PRESENCE_HASH, field, JSON.stringify(nextParsed));
            restoredAny = true;
          } catch { /* skip malformed entry */ }
        }
        if (restoredAny) state.writeHealthy = true;
      } catch (err) {
        recordRedisWriteError(err, 'restoreAvailabilityFromCall');
      }
    }

    return getUserPresence(uid);
  }

  async function removeActiveSession(userId, sessionId = 'default') {
    const uid = String(userId);
    const sid = String(sessionId || 'default');
    localSessions.delete(`${uid}::${sid}`);

    const remainingLocal = Array.from(localSessions.values()).filter(s => s.userId === uid);
    if (remainingLocal.length > 0) {
      localPresenceFallback.set(uid, remainingLocal[0]);
    } else {
      localPresenceFallback.delete(uid);
    }

    const client = getActiveRedisClient();
    let remainingRemoteCount = 0;
    if (isClientReady(client) && typeof client.hDel === 'function') {
      try {
        await client.hDel(INSTANCE_PRESENCE_HASH, `${uid}::${instanceId}::${sid}`);
        // Also clean any legacy 2-part field format `${uid}::${instanceId}` if present
        await client.hDel(INSTANCE_PRESENCE_HASH, `${uid}::${instanceId}`).catch(() => {});
        if (typeof client.hGetAll === 'function') {
          const allSessions = await client.hGetAll(INSTANCE_PRESENCE_HASH);
          const now = Date.now();
          for (const [field, raw] of Object.entries(allSessions || {})) {
            if (!field.startsWith(`${uid}::`)) continue;
            try {
              const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
              if (parsed?.expiresAtMs && parsed.expiresAtMs > now) {
                remainingRemoteCount++;
              } else {
                await client.hDel(INSTANCE_PRESENCE_HASH, field);
              }
            } catch {
              await client.hDel(INSTANCE_PRESENCE_HASH, field);
            }
          }
        }
        if (remainingRemoteCount === 0 && remainingLocal.length === 0) {
          await client.hDel(LEGACY_PRESENCE_HASH, uid);
        }
      } catch (err) {
        recordRedisWriteError(err, 'removeActiveSession');
      }
    }

    const presence = await getUserPresence(uid);
    const stillOnline = Boolean(presence) || remainingLocal.length > 0 || remainingRemoteCount > 0;
    return {
      stillOnline,
      remainingSessions: presence?.activeSessions || remainingLocal.length || remainingRemoteCount,
      presence,
      lastSeen: new Date().toISOString()
    };
  }

  async function removeActiveUser(userId) {
    return removeActiveSession(userId, 'default');
  }

  async function getActiveUsers() {
    const client = getActiveRedisClient();
    const collected = [];
    const seenSessionKeys = new Set();
    let redisReadOk = false;

    if (isClientReady(client) && typeof client.hGetAll === 'function') {
      try {
        const instanceSessions = await client.hGetAll(INSTANCE_PRESENCE_HASH);
        redisReadOk = true;
        const now = Date.now();

        for (const [field, raw] of Object.entries(instanceSessions || {})) {
          try {
            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (!parsed?.userId) continue;
            if (parsed.expiresAtMs && parsed.expiresAtMs <= now) {
              if (typeof client.hDel === 'function' && !state.permissionDenied) {
                client.hDel(INSTANCE_PRESENCE_HASH, field).catch(() => {});
              }
              continue;
            }
            seenSessionKeys.add(`${parsed.userId}::${parsed.sessionId || field}`);
            collected.push(parsed);
          } catch { /* skip corrupt entry */ }
        }

        if (collected.length === 0 && !state.permissionDenied && state.writeHealthy !== false) {
          const usersHash = await client.hGetAll(LEGACY_PRESENCE_HASH);
          Object.entries(usersHash || {}).forEach(([field, raw]) => {
            try {
              const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
              if (!parsed?.userId) return;
              // Never revive ghost entries missing a valid future TTL
              if (!parsed.expiresAtMs || parsed.expiresAtMs <= now) {
                if (typeof client.hDel === 'function') {
                  client.hDel(LEGACY_PRESENCE_HASH, field).catch(() => {});
                }
                return;
              }
              collected.push(parsed);
            } catch { /* ignore */ }
          });
        }
      } catch (err) {
        recordRedisWriteError(err, 'getActiveUsers');
      }
    }

    // If Redis read failed or Redis writes are denied (NOPERM read-only token), include live localSessions
    if (!redisReadOk || state.writeHealthy === false || state.permissionDenied) {
      const now = Date.now();
      for (const s of localSessions.values()) {
        if (s.expiresAtMs && s.expiresAtMs <= now) continue;
        const k = `${s.userId}::${s.sessionId || 'default'}`;
        if (!seenSessionKeys.has(k)) {
          collected.push(s);
        }
      }
    }

    return aggregatePresenceEntries(collected);
  }

  async function getUserPresence(userId) {
    const uid = String(userId);
    const list = await getActiveUsers();
    return list.find(u => String(u.userId) === uid) || null;
  }

  async function getActiveUsersCount() {
    const list = await getActiveUsers();
    return list.length;
  }

  async function isUserActive(userId) {
    const p = await getUserPresence(userId);
    return Boolean(p);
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
        instanceId,
        sharedConfigured: false,
        crossInstanceCoordinated: false,
        writable: false,
        permissionDenied: false,
        connected: Boolean(localDiag?.connected),
        status: hasLocalRedis ? (localDiag?.status === 'failing' ? 'degraded' : 'single-node-only') : 'memory-fallback',
        reconnecting: false,
        reconnectAttempts: 0,
        latencyMs: localDiag?.latencyMs ?? null,
        activeUsersCount: localPresenceFallback.size,
        activeSessionsCount: localSessions.size,
        lastConnectedAt: null,
        lastDisconnectedAt: null,
        lastError: state.lastError,
        metrics: { ...state.metrics },
        presence: {
          status: hasLocalRedis ? 'single-node-only' : 'memory-fallback',
          writable: false,
          activeUsersCount: localPresenceFallback.size,
          activeSessionsCount: localSessions.size
        },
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
        if (pingOk && state.writeHealthy === null && !state.permissionDenied && process.env.NODE_ENV !== 'test') {
          await verifyWriteCapability();
        }
        activeUsersCount = await getActiveUsersCount();
        lastError = state.lastError;
      } catch (err) {
        latencyMs = Date.now() - started;
        lastError = err?.message || 'Coordination Redis ping failed';
        state.metrics.errors++;
      }
    }

    const writable = !state.permissionDenied && state.writeHealthy !== false;
    const adapterConnected = Boolean(state.adapter.connected && pingOk && writable);
    const crossInstanceCoordinated = Boolean(pingOk && adapterConnected && writable);
    const computedStatus = !pingOk
      ? 'failing'
      : (state.permissionDenied || !writable
          ? 'failing'
          : (adapterConnected ? 'healthy' : 'degraded'));

    return {
      mode: 'shared-redis',
      instanceId,
      sharedConfigured: true,
      crossInstanceCoordinated,
      writable,
      permissionDenied: state.permissionDenied,
      connected: pingOk,
      status: computedStatus,
      reconnecting: state.reconnecting,
      reconnectAttempts: state.reconnectAttempts,
      latencyMs,
      activeUsersCount,
      activeSessionsCount: localSessions.size,
      lastConnectedAt: state.lastConnectedAt,
      lastDisconnectedAt: state.lastDisconnectedAt,
      lastError,
      metrics: { ...state.metrics },
      presence: {
        status: computedStatus,
        writable,
        activeUsersCount,
        activeSessionsCount: localSessions.size
      },
      adapter: {
        ...state.adapter,
        connected: adapterConnected,
        writable,
        crossInstanceCoordinated
      }
    };
  }

  async function shutdown() {
    if (presenceHeartbeatTimer) {
      clearInterval(presenceHeartbeatTimer);
      presenceHeartbeatTimer = null;
    }
    adapterAttached = false;
    const clients = [pubClient, subClient, (sharedConfigured && ownsCoordClient) ? coordClient : null].filter(Boolean);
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
    instanceId,
    sharedConfigured,
    isWritable: () => !state.permissionDenied && state.writeHealthy !== false,
    isCrossInstanceCoordinated: () => Boolean(sharedConfigured && isClientReady(coordClient) && state.adapter.connected && state.writeHealthy !== false && !state.permissionDenied),
    isReady: () => isClientReady(getActiveRedisClient()),
    getClient: getActiveRedisClient,
    verifyWriteCapability,
    initSocketAdapter,
    setAdapterStatus,
    setActiveSession,
    setActiveUser,
    heartbeatSession,
    updateSessionAvailability,
    restoreAvailabilityFromCall,
    flushLocalSessionsToRedis,
    removeActiveSession,
    removeActiveUser,
    getUserPresence,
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
