const mongoose = require('mongoose');

const BASE_RECONNECT_DELAY_MS = 2000;
const MAX_RECONNECT_DELAY_MS = 30000;

const dbState = {
  listenersAttached: false,
  inFlightConnect: null,
  reconnectTimer: null,
  reconnectAttempts: 0,
  shuttingDown: false,
  startupHooksExecuted: false,
  lastConnectedAt: null,
  lastDisconnectedAt: null,
  lastError: null,
  lastErrorAt: null
};

function sanitizeDbErrorMessage(err) {
  const raw = String(err?.message || err || 'Database connection failed');
  return raw.replace(/mongodb(?:\+srv)?:\/\/[^@\s]+@/gi, 'mongodb://[REDACTED]@');
}

function isLocalhostMongoUri(uri) {
  return /^mongodb:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?:[:/]|$)/i.test(String(uri || '').trim());
}

function validateMongoUriFormat(uri) {
  return /^mongodb(?:\+srv)?:\/\/.+/i.test(String(uri || '').trim());
}

/**
 * Resolve and validate the MongoDB connection URI.
 * Never falls back to localhost in production.
 * Never logs the URI or credentials.
 */
function resolveMongoUri(env = process.env) {
  const isProduction = env.NODE_ENV === 'production';
  const configured = typeof env.MONGODB_URI === 'string' ? env.MONGODB_URI.trim() : '';

  if (!configured) {
    if (isProduction) {
      throw new Error('MONGODB_URI is required in production (localhost fallback is disabled).');
    }
    return 'mongodb://localhost:27017/alumnex-connect';
  }

  if (!validateMongoUriFormat(configured)) {
    throw new Error('MONGODB_URI must start with mongodb:// or mongodb+srv://.');
  }

  if (isProduction && isLocalhostMongoUri(configured) && env.ALLOW_LOCAL_MONGO_IN_PROD !== 'true') {
    throw new Error('MONGODB_URI cannot point to localhost in production.');
  }

  return configured;
}

/**
 * Conservative pool and timeout configuration tuned for Render Free Tier + MongoDB Atlas.
 * - minPoolSize: 0 avoids holding idle sockets while an instance is sleeping/idle.
 * - serverSelectionTimeoutMS: 20000 tolerates Atlas M0 cold DNS/SRV/TLS/primary discovery.
 */
function getMongoOptions(env = process.env) {
  const maxPool = Number(env.MONGO_MAX_POOL_SIZE || 10);
  const minPool = env.MONGO_MIN_POOL_SIZE !== undefined ? Number(env.MONGO_MIN_POOL_SIZE) : 0;
  const serverSelectionTimeoutMS = Number(env.MONGO_SERVER_SELECTION_TIMEOUT_MS || 20000);
  const connectTimeoutMS = Number(env.MONGO_CONNECT_TIMEOUT_MS || 15000);
  const socketTimeoutMS = Number(env.MONGO_SOCKET_TIMEOUT_MS || 25000);
  const maxIdleTimeMS = Number(env.MONGO_MAX_IDLE_TIME_MS || 60000);

  return {
    family: 4,
    maxPoolSize: Number.isFinite(maxPool) ? Math.min(20, Math.max(5, maxPool)) : 10,
    minPoolSize: Number.isFinite(minPool) ? Math.max(0, Math.min(5, minPool)) : 0,
    serverSelectionTimeoutMS: Number.isFinite(serverSelectionTimeoutMS) ? Math.max(5000, serverSelectionTimeoutMS) : 20000,
    connectTimeoutMS: Number.isFinite(connectTimeoutMS) ? Math.max(5000, connectTimeoutMS) : 15000,
    socketTimeoutMS: Number.isFinite(socketTimeoutMS) ? Math.max(10000, socketTimeoutMS) : 25000,
    maxIdleTimeMS: Number.isFinite(maxIdleTimeMS) ? Math.max(15000, maxIdleTimeMS) : 60000
  };
}

function isDbReady() {
  return mongoose.connection?.readyState === 1;
}

function getDbDiagnostics() {
  const readyState = mongoose.connection?.readyState ?? 0;
  const readyStateMap = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting'
  };

  return {
    ready: readyState === 1,
    readyState,
    stateLabel: readyStateMap[readyState] || 'unknown',
    reconnectAttempts: dbState.reconnectAttempts,
    lastConnectedAt: dbState.lastConnectedAt,
    lastDisconnectedAt: dbState.lastDisconnectedAt,
    lastError: dbState.lastError,
    lastErrorAt: dbState.lastErrorAt
  };
}

function clearReconnectTimer() {
  if (dbState.reconnectTimer) {
    clearTimeout(dbState.reconnectTimer);
    dbState.reconnectTimer = null;
  }
}

function attachConnectionListeners({ onConnected } = {}) {
  if (dbState.listenersAttached) return;
  dbState.listenersAttached = true;

  mongoose.connection.on('connected', () => {
    dbState.lastConnectedAt = new Date().toISOString();
    dbState.lastError = null;
    dbState.reconnectAttempts = 0;
    clearReconnectTimer();
    console.log('[MongoDB] Connected');
    if (typeof onConnected === 'function' && !dbState.startupHooksExecuted) {
      dbState.startupHooksExecuted = true;
      Promise.resolve(onConnected()).catch((err) => {
        console.warn('[MongoDB] Post-connect startup hook warning:', sanitizeDbErrorMessage(err));
      });
    }
  });

  mongoose.connection.on('reconnected', () => {
    dbState.lastConnectedAt = new Date().toISOString();
    dbState.lastError = null;
    dbState.reconnectAttempts = 0;
    clearReconnectTimer();
    console.log('[MongoDB] Reconnected');
  });

  mongoose.connection.on('disconnected', () => {
    dbState.lastDisconnectedAt = new Date().toISOString();
    console.warn('[MongoDB] Disconnected');
    if (!dbState.shuttingDown && process.env.NODE_ENV !== 'test') {
      scheduleReconnect({ onConnected });
    }
  });

  mongoose.connection.on('error', (err) => {
    dbState.lastError = sanitizeDbErrorMessage(err);
    dbState.lastErrorAt = new Date().toISOString();
    console.error('[MongoDB] Connection error:', dbState.lastError);
  });
}

function scheduleReconnect({ onConnected } = {}) {
  if (dbState.shuttingDown || dbState.reconnectTimer || isDbReady()) {
    return;
  }

  dbState.reconnectAttempts += 1;
  const exp = Math.min(dbState.reconnectAttempts - 1, 4);
  const jitter = Math.floor(Math.random() * 500);
  const delayMs = Math.min(MAX_RECONNECT_DELAY_MS, BASE_RECONNECT_DELAY_MS * (2 ** exp)) + jitter;

  dbState.reconnectTimer = setTimeout(() => {
    dbState.reconnectTimer = null;
    if (!dbState.shuttingDown && !isDbReady()) {
      connectMongo({ onConnected }).catch(() => {
        // Error captured in dbState; next backoff scheduled cleanly
      });
    }
  }, delayMs);

  if (typeof dbState.reconnectTimer.unref === 'function') {
    dbState.reconnectTimer.unref();
  }
}

/**
 * Establish a single shared Mongoose connection with bounded exponential retry
 * on initial connect or unexpected disconnects.
 */
async function connectMongo({ onConnected, uriOverride = null, env = process.env } = {}) {
  if (isDbReady()) {
    return mongoose.connection;
  }

  if (dbState.inFlightConnect) {
    return dbState.inFlightConnect;
  }

  dbState.shuttingDown = false;
  attachConnectionListeners({ onConnected });

  let uri;
  try {
    uri = uriOverride || resolveMongoUri(env);
  } catch (configErr) {
    dbState.lastError = sanitizeDbErrorMessage(configErr);
    dbState.lastErrorAt = new Date().toISOString();
    throw configErr;
  }

  const options = getMongoOptions(env);

  dbState.inFlightConnect = mongoose.connect(uri, options)
    .then(async (conn) => {
      dbState.lastConnectedAt = new Date().toISOString();
      dbState.lastError = null;
      dbState.reconnectAttempts = 0;
      clearReconnectTimer();

      if (typeof onConnected === 'function' && !dbState.startupHooksExecuted) {
        dbState.startupHooksExecuted = true;
        await Promise.resolve(onConnected()).catch((err) => {
          console.warn('[MongoDB] Post-connect startup hook warning:', sanitizeDbErrorMessage(err));
        });
      }

      return conn;
    })
    .catch((err) => {
      dbState.lastError = sanitizeDbErrorMessage(err);
      dbState.lastErrorAt = new Date().toISOString();
      console.error('[MongoDB] Initial/reconnect attempt failed:', dbState.lastError);
      if (env.NODE_ENV !== 'test' && !dbState.shuttingDown) {
        scheduleReconnect({ onConnected });
      }
      throw err;
    })
    .finally(() => {
      dbState.inFlightConnect = null;
    });

  return dbState.inFlightConnect;
}

async function disconnectMongo() {
  dbState.shuttingDown = true;
  clearReconnectTimer();
  if (mongoose.connection?.readyState !== 0) {
    await mongoose.disconnect();
  }
}

function resetDbStateForTest() {
  clearReconnectTimer();
  dbState.inFlightConnect = null;
  dbState.reconnectAttempts = 0;
  dbState.shuttingDown = false;
  dbState.startupHooksExecuted = false;
  dbState.lastConnectedAt = null;
  dbState.lastDisconnectedAt = null;
  dbState.lastError = null;
  dbState.lastErrorAt = null;
}

module.exports = {
  resolveMongoUri,
  getMongoOptions,
  connectMongo,
  disconnectMongo,
  isDbReady,
  getDbDiagnostics,
  sanitizeDbErrorMessage,
  isLocalhostMongoUri,
  validateMongoUriFormat,
  resetDbStateForTest
};
