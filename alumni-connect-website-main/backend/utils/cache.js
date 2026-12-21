const { createClient } = require('redis');
const crypto = require('crypto');

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// IN-MEMORY CACHE FOR DEV / TESTS / FALLBACK
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const memoryStore = new Map();

function cleanExpiredMemoryKey(key) {
  const item = memoryStore.get(key);
  if (!item) return null;
  if (item.expiresAt && Date.now() > item.expiresAt) {
    memoryStore.delete(key);
    return null;
  }
  return item;
}

const mockClient = {
  on: (event, cb) => {},
  connect: async () => console.log('Mock Redis Connected'),
  get: async (key) => {
    const item = cleanExpiredMemoryKey(key);
    return item ? item.value : null;
  },
  set: async (key, val, opts) => {
    const ttl = opts?.EX ? opts.EX * 1000 : null;
    if (opts?.NX) {
      if (cleanExpiredMemoryKey(key)) return null;
    }
    memoryStore.set(key, {
      value: val,
      expiresAt: ttl ? Date.now() + ttl : null
    });
    return 'OK';
  },
  del: async (key) => {
    const existed = memoryStore.has(key);
    memoryStore.delete(key);
    return existed ? 1 : 0;
  },
  flushAll: async () => {
    memoryStore.clear();
  },
  duplicate: function() { return this; },
  psubscribe: async () => {},
  punsubscribe: async () => {},
  subscribe: async () => {},
  unsubscribe: async () => {},
  publish: async () => 0,
  quit: async () => {}
};

const mockMetrics = { hits: 0, misses: 0, sets: 0, errors: 0 };

const mockCache = {
  get: async (key) => {
    const item = cleanExpiredMemoryKey(key);
    if (!item) {
      mockMetrics.misses++;
      return undefined;
    }
    mockMetrics.hits++;
    try {
      return JSON.parse(item.value);
    } catch {
      return item.value;
    }
  },
  set: async (key, value, ttl = 1800) => {
    mockMetrics.sets++;
    memoryStore.set(key, {
      value: JSON.stringify(value),
      expiresAt: ttl ? Date.now() + ttl * 1000 : null
    });
    return true;
  },
  del: async (key) => {
    const existed = memoryStore.has(key);
    memoryStore.delete(key);
    return existed ? 1 : 0;
  },
  flushAll: async () => {
    memoryStore.clear();
  },
  setNX: async (key, value, ttlSeconds = 60) => {
    if (cleanExpiredMemoryKey(key)) {
      return false; // Key already exists and hasn't expired
    }
    memoryStore.set(key, {
      value: JSON.stringify(value),
      expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null
    });
    return true;
  },
  acquireLock: async (lockKey, ttlSeconds = 60, customValue = null) => {
    const lockValue = customValue || `${process.pid}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const acquired = await mockCache.setNX(lockKey, lockValue, ttlSeconds);
    return {
      acquired,
      lockValue: acquired ? lockValue : null
    };
  },
  releaseLock: async (lockKey, lockValue) => {
    const item = cleanExpiredMemoryKey(lockKey);
    if (!item) return false;
    let storedVal;
    try {
      storedVal = JSON.parse(item.value);
    } catch {
      storedVal = item.value;
    }
    if (storedVal === lockValue) {
      memoryStore.delete(lockKey);
      return true;
    }
    return false;
  },
  getDiagnostics: async () => {
    const totalLookups = mockMetrics.hits + mockMetrics.misses;
    return {
      mode: 'memory-fallback',
      configured: false,
      connected: true,
      status: process.env.NODE_ENV === 'production' ? 'degraded' : 'healthy',
      latencyMs: 0,
      keysCount: memoryStore.size,
      hits: mockMetrics.hits,
      misses: mockMetrics.misses,
      sets: mockMetrics.sets,
      errors: mockMetrics.errors,
      hitRatePercent: totalLookups > 0 ? Math.round((mockMetrics.hits / totalLookups) * 100) : 100
    };
  },
  client: mockClient
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// REAL REDIS CLIENT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const sanitizeCacheRedisUrl = (raw) => {
  if (!raw || typeof raw !== 'string') return 'redis://127.0.0.1:6379';
  let cleaned = raw.trim().replace(/^REDIS_URL\s*=\s*/i, '').trim();
  if ((cleaned.startsWith('"') && cleaned.endsWith('"')) || (cleaned.startsWith("'") && cleaned.endsWith("'"))) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned || 'redis://127.0.0.1:6379';
};

const initRealRedis = () => {
  const redisState = {
    reconnecting: false,
    reconnectAttempts: 0,
    lastConnectedAt: null,
    lastDisconnectedAt: null,
    lastError: null
  };

  let redisClient;
  try {
    redisClient = createClient({
      url: sanitizeCacheRedisUrl(process.env.REDIS_URL),
      socket: {
        reconnectStrategy: (retries) => {
          redisState.reconnecting = true;
          redisState.reconnectAttempts = retries + 1;
          return Math.min(5000, Math.max(250, retries * 400));
        }
      }
    });
  } catch (err) {
    console.error('Invalid REDIS_URL configuration; using safe in-memory fallback:', err.message);
    return {
      ...mockCache,
      getDiagnostics: async () => ({
        ...(await mockCache.getDiagnostics()),
        configured: Boolean(process.env.REDIS_URL),
        connected: false,
        status: 'failing',
        lastError: 'Invalid REDIS_URL configuration format'
      })
    };
  }

  redisClient.on('error', (err) => {
    redisState.lastError = err?.message || 'Redis error';
    console.log('Redis Client Error', redisState.lastError);
  });
  redisClient.on('reconnecting', () => {
    redisState.reconnecting = true;
    redisState.lastDisconnectedAt = redisState.lastDisconnectedAt || new Date().toISOString();
  });
  redisClient.on('ready', () => {
    redisState.reconnecting = false;
    redisState.reconnectAttempts = 0;
    redisState.lastConnectedAt = new Date().toISOString();
    redisState.lastError = null;
  });
  redisClient.on('end', () => {
    redisState.reconnecting = false;
    redisState.lastDisconnectedAt = new Date().toISOString();
  });
  redisClient.on('connect', () => console.log('Connected to Redis'));

  if (process.env.NODE_ENV !== 'test') {
    (async () => {
      try {
        await redisClient.connect();
      } catch (err) {
        console.error('Failed to connect to Redis initially:', err.message);
      }
    })();
  }

  // Lua script for atomic lock release (ensures worker only deletes its own lock)
  const RELEASE_LOCK_LUA = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;

  const redisMetrics = { hits: 0, misses: 0, sets: 0, errors: 0 };

  return {
    get: async (key) => {
      try {
        const value = await redisClient.get(key);
        if (!value) {
          redisMetrics.misses++;
          return undefined;
        }
        redisMetrics.hits++;
        return JSON.parse(value);
      } catch (err) {
        redisMetrics.errors++;
        return undefined;
      }
    },
    set: async (key, value, ttl = 1800) => {
      try {
        await redisClient.set(key, JSON.stringify(value), { EX: ttl });
        redisMetrics.sets++;
        return true;
      } catch (err) {
        redisMetrics.errors++;
        return false;
      }
    },
    del: async (key) => {
      try {
        return await redisClient.del(key);
      } catch (err) {
        return 0;
      }
    },
    flushAll: async () => {
      try { await redisClient.flushAll(); } catch (err) {}
    },
    /**
     * Atomically set key if not exists (SET key val NX EX ttl)
     * @param {string} key
     * @param {*} value
     * @param {number} ttlSeconds
     * @returns {Promise<boolean>} true if key was set, false if key already existed
     */
    setNX: async (key, value, ttlSeconds = 60) => {
      try {
        const result = await redisClient.set(key, JSON.stringify(value), {
          NX: true,
          EX: ttlSeconds
        });
        return result === 'OK';
      } catch (err) {
        console.warn(`[Cache] setNX error on key ${key}:`, err.message);
        return false;
      }
    },
    /**
     * Acquire an atomic distributed lock with safe expiration
     * @param {string} lockKey
     * @param {number} ttlSeconds
     * @param {string|null} customValue
     * @returns {Promise<{ acquired: boolean, lockValue: string|null }>}
     */
    acquireLock: async (lockKey, ttlSeconds = 60, customValue = null) => {
      const lockValue = customValue || `${process.pid}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      try {
        const result = await redisClient.set(lockKey, JSON.stringify(lockValue), {
          NX: true,
          EX: ttlSeconds
        });
        const acquired = result === 'OK';
        return {
          acquired,
          lockValue: acquired ? lockValue : null
        };
      } catch (err) {
        console.warn(`[Cache] acquireLock error on key ${lockKey}:`, err.message);
        return { acquired: false, lockValue: null };
      }
    },
    /**
     * Atomically release lock only if the current owner matches lockValue
     * @param {string} lockKey
     * @param {string} lockValue
     * @returns {Promise<boolean>}
     */
    releaseLock: async (lockKey, lockValue) => {
      try {
        const result = await redisClient.eval(RELEASE_LOCK_LUA, {
          keys: [lockKey],
          arguments: [JSON.stringify(lockValue)]
        });
        return result === 1;
      } catch (err) {
        console.warn(`[Cache] releaseLock error on key ${lockKey}:`, err.message);
        return false;
      }
    },
    getDiagnostics: async () => {
      const configured = Boolean(process.env.REDIS_URL);
      const isOpen = Boolean(redisClient.isReady || redisClient.isOpen);
      const started = Date.now();
      let pingOk = false;
      let latencyMs = null;
      let keysCount = null;
      let lastError = redisState.lastError;

      if (isOpen && typeof redisClient.ping === 'function') {
        try {
          const pong = await redisClient.ping();
          latencyMs = Date.now() - started;
          pingOk = pong === 'PONG' || Boolean(pong);
          if (typeof redisClient.dbSize === 'function') {
            keysCount = await redisClient.dbSize();
          }
        } catch (err) {
          latencyMs = Date.now() - started;
          lastError = err.message;
          redisMetrics.errors++;
        }
      }

      const totalLookups = redisMetrics.hits + redisMetrics.misses;
      return {
        mode: 'redis',
        configured,
        connected: pingOk,
        status: pingOk ? 'healthy' : configured ? 'failing' : 'degraded',
        latencyMs,
        keysCount,
        hits: redisMetrics.hits,
        misses: redisMetrics.misses,
        sets: redisMetrics.sets,
        errors: redisMetrics.errors,
        hitRatePercent: totalLookups > 0 ? Math.round((redisMetrics.hits / totalLookups) * 100) : 100,
        reconnecting: redisState.reconnecting,
        reconnectAttempts: redisState.reconnectAttempts,
        lastConnectedAt: redisState.lastConnectedAt,
        lastDisconnectedAt: redisState.lastDisconnectedAt,
        lastError
      };
    },
    client: redisClient
  };
};

// Use real Redis in production or if a REDIS_URL is explicitly set
const useRealRedis = process.env.NODE_ENV === 'production' || process.env.REDIS_URL;

module.exports = useRealRedis ? initRealRedis() : mockCache;
