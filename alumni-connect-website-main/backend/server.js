const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const cookieParser = require('cookie-parser');
const mongoSanitize = require('express-mongo-sanitize');
const hpp = require('hpp');

// Load environment variables
dotenv.config();

// Validate critical security environment variables on startup
const validateEnv = require('./config/validateEnv');
validateEnv();

const { initBackendSentry } = require('./utils/sentry');
initBackendSentry();

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

const allowedOrigins = [
  "https://localhost",
  "capacitor://localhost"
];

if (process.env.NODE_ENV !== 'production') {
  allowedOrigins.push(
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost",
    "http://10.0.2.2:3000",
    "http://10.0.2.2"
  );
}

if (process.env.FRONTEND_URL) {
  process.env.FRONTEND_URL.split(',').forEach(url => {
    if (url.trim()) allowedOrigins.push(url.trim());
  });
}

const { createAdapter } = require('@socket.io/redis-adapter');
const cache = require('./utils/cache');
const coordinationRedis = require('./utils/coordinationRedis');

// Socket.IO setup
const io = socketIo(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true
  }
});

if (process.env.NODE_ENV !== 'test') {
  coordinationRedis.initSocketAdapter(io, createAdapter).catch((err) => {
    console.error('Socket coordination Redis adapter error:', err?.message || err);
  });
}

app.set('io', io);

// Middleware
app.use(helmet({
  frameguard: {
    action: 'deny'
  },
  xContentTypeOptions: true,
  referrerPolicy: {
    policy: 'strict-origin-when-cross-origin'
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  },
  contentSecurityPolicy: {
    reportOnly: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://accounts.google.com", "https://apis.google.com", "https://cdn.jsdelivr.net"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "blob:", "https://res.cloudinary.com", "https://*.googleusercontent.com", "https://images.unsplash.com"],
      mediaSrc: ["'self'", "blob:", "https://res.cloudinary.com"],
      connectSrc: [
        "'self'",
        "https://accounts.google.com",
        "https://api.groq.com",
        "https://res.cloudinary.com",
        "https://*.firebaseio.com",
        "https://identitytoolkit.googleapis.com",
        "https://*.livekit.cloud",
        "wss://*.livekit.cloud",
        "https://*.ingest.sentry.io",
        "https://*.sentry.io",
        "wss:",
        "ws:"
      ],
      frameSrc: ["'self'", "https://accounts.google.com"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: []
    }
  }
}));

// Disable caching for sensitive API endpoints
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
app.use(compression());
app.use(morgan('combined'));
const corsOptions = {
  origin: function (origin, callback) {
    if (!origin || allowedOrigins.indexOf(origin) !== -1 || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      console.warn('CORS Rejected Origin:', origin);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  exposedHeaders: ['X-CSRF-Token', 'X-Correlation-ID', 'Content-Disposition']
};
app.use(cors(corsOptions));
app.use(require('./middleware/correlation'));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5000, // relaxed limit to prevent 429 errors during normal app usage
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.ip || req.connection.remoteAddress || 'unknown';
  }
});
app.use('/api/', limiter);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 requests per 15 minutes for auth endpoints
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many authentication attempts, please try again later.'
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

app.use(express.json({
  limit: '10mb',
  verify: (req, _res, buf) => {
    if (req.originalUrl && req.originalUrl.startsWith('/api/github/webhook')) {
      req.rawBody = buf;
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());
app.use(require('./middleware/csrf'));
app.use(mongoSanitize());
app.use(hpp());

const { connectMongo, getDbDiagnostics, isDbReady } = require('./config/db');

async function runPostConnectStartupHooks() {
  // Firebase Admin Diagnostics (Section 44)
  const firebaseAdmin = require('./services/firebaseAdmin');
  firebaseAdmin.logDiagnostics();

  // Database Cleanup: Purge legacy fake fcm_dev_* tokens (Section 48)
  try {
    const NotificationDevice = require('./models/NotificationDevice');
    const cleaned = await NotificationDevice.deleteMany({
      platform: 'android',
      pushToken: { $regex: /^fcm_dev_/ }
    });
    if (cleaned.deletedCount > 0) {
      console.log(`[NotificationDevice] Database cleanup: Removed ${cleaned.deletedCount} legacy mock token(s).`);
    }
  } catch (cleanErr) {
    console.warn('[NotificationDevice] Startup cleanup note:', cleanErr.message);
  }

  // Google Calendar Configuration & Encryption Key Startup Validation (Step 20)
  try {
    const encryptionKey = process.env.ENCRYPTION_KEY || process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY;
    if (!encryptionKey) {
      console.warn('[Startup] [GoogleCalendar] Warning: Neither ENCRYPTION_KEY nor GOOGLE_CALENDAR_ENCRYPTION_KEY is configured. Dedicated encryption requires a secure 32-byte secret.');
    } else {
      console.log('[Startup] [GoogleCalendar] Token encryption engine validated.');
    }

    const rawCalClientId = (process.env.GOOGLE_CALENDAR_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim();
    const rawCalSecret = (process.env.GOOGLE_CALENDAR_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '').trim();
    if (rawCalClientId && rawCalSecret) {
      const calMask = rawCalClientId.length > 25
        ? `${rawCalClientId.substring(0, 8)}...${rawCalClientId.substring(rawCalClientId.length - 20)}`
        : 'configured';
      console.log(`[Startup] [GoogleCalendar] OAuth client loaded: ${calMask}`);
    } else {
      console.warn('[Startup] [GoogleCalendar] Note: Google Calendar OAuth client credentials are not fully set.');
    }
  } catch (calInitErr) {
    console.warn('[Startup] [GoogleCalendar] Init note:', calInitErr.message);
  }
}

if (process.env.NODE_ENV !== 'test') {
  connectMongo({ onConnected: runPostConnectStartupHooks })
    .catch((err) => {
      console.error('MongoDB startup connection warning (automatic reconnect scheduled):', err.message);
    });
}

// --- API ROUTES ---
app.use('/api/auth', require('./routes/auth'));
app.use('/api/mfa', require('./routes/mfa'));
app.use('/api/users', require('./routes/users'));
app.use('/api/mentorship', require('./routes/mentorship'));
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/events', require('./routes/events'));
app.use('/api/forum', require('./routes/forum'));
app.use('/api/contests', require('./routes/contests'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/calls', require('./routes/calls'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/upload', require('./routes/upload'));
app.use('/api/dev-activity', require('./routes/devActivity'));
app.use('/api/leaderboard', require('./routes/leaderboard'));
app.use('/api/feedback', require('./routes/feedback'));
app.use('/api/helpdesk', require('./routes/helpdesk'));
app.use('/api/projects', require('./routes/workspaceProjects'));
app.use('/api/projects', require('./routes/workspaceBoards'));
app.use('/api/projects', require('./routes/workspaceRoadmapPages'));
app.use('/api/projects', require('./routes/projects'));
app.use('/api/issues', require('./routes/workspaceIssues'));
app.use('/api/sprints', require('./routes/workspaceSprints'));
app.use('/api/epics', require('./routes/workspaceEpics'));
app.use('/api/releases', require('./routes/workspaceReleases'));
app.use('/api/components', require('./routes/workspaceComponents'));
app.use('/api/filters', require('./routes/workspaceFilters'));
app.use('/api/workflows', require('./routes/workspaceWorkflows'));
app.use('/api/reports', require('./routes/workspaceReports'));
app.use('/api/dashboards', require('./routes/workspaceDashboards'));
app.use('/api/automation', require('./routes/workspaceAutomation'));
app.use('/api/project-activity', require('./routes/projectActivity'));
app.use('/api/institutions', require('./routes/institutions'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/tech-hub', require('./routes/tech-hub'));
app.use('/api/business', require('./routes/business'));
app.use('/api/activity', require('./routes/activity'));
app.use('/api/integrations/custom', require('./routes/customIntegrations'));
app.use('/api/google-calendar', require('./routes/googleCalendar'));
app.use('/api/github', require('./routes/githubIntegration'));

// Socket.IO connection handling
require('./socket/socketHandler')(io);

// --- ROOT WELCOME & HEALTH ROUTES ---
// Placed ABOVE 404 handler for fast probing and monitoring
app.get('/', (req, res) => {
  res.send('Alumni Portal Server is up and running!');
});

// Lightweight short-lived cache for /api/health dependency probes (prevents Redis ping storms)
const HEALTH_DIAG_CACHE_MS = 15000;
let cachedHealthDeps = null;
let cachedHealthDepsAt = 0;
let inFlightHealthDeps = null;

async function getHealthDependencies(fresh = false) {
  const now = Date.now();
  const useCache = process.env.NODE_ENV !== 'test' && !fresh;
  if (useCache && cachedHealthDeps && now - cachedHealthDepsAt < HEALTH_DIAG_CACHE_MS) {
    return cachedHealthDeps;
  }
  if (useCache && inFlightHealthDeps) {
    return inFlightHealthDeps;
  }

  const run = (async () => {
    let redisStats = null;
    let coordStats = null;
    try {
      [redisStats, coordStats] = await Promise.all([
        typeof cache.getDiagnostics === 'function'
          ? cache.getDiagnostics().catch(err => ({ mode: 'unknown', connected: false, status: 'failing', error: err.message }))
          : null,
        typeof coordinationRedis.getDiagnostics === 'function'
          ? coordinationRedis.getDiagnostics().catch(err => ({ mode: 'unknown', sharedConfigured: Boolean(process.env.SOCKET_REDIS_URL), crossInstanceCoordinated: false, connected: false, status: 'failing', error: err.message }))
          : null
      ]);
    } catch (err) {
      redisStats = { mode: 'unknown', connected: false, status: 'failing', error: err.message };
    }
    const result = { redisStats, coordStats };
    if (process.env.NODE_ENV !== 'test') {
      cachedHealthDeps = result;
      cachedHealthDepsAt = Date.now();
    }
    return result;
  })();

  if (useCache) {
    inFlightHealthDeps = run.finally(() => { inFlightHealthDeps = null; });
    return inFlightHealthDeps;
  }
  return run;
}

function buildLivenessPayload() {
  const mem = process.memoryUsage();
  const os = require('os');
  return {
    status: 'ok',
    mode: 'liveness',
    service: 'alumnex-backend',
    instance: process.env.RENDER_SERVICE_NAME || process.env.RENDER_EXTERNAL_URL || os.hostname(),
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    memory: {
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      heapTotalMb: Math.round(mem.heapTotal / (1024 * 1024))
    },
    timestamp: new Date().toISOString()
  };
}

// Level 1: Process Liveness (must ALWAYS succeed when Node is alive, even during Mongo outages)
app.get('/api/health/live', (req, res) => {
  return res.status(200).json(buildLivenessPayload());
});

// Level 2: Service Readiness (verifies MongoDB is connected and ready for database-dependent requests)
app.get('/api/health/ready', (req, res) => {
  const dbDiag = getDbDiagnostics();
  const ready = isDbReady();
  const os = require('os');

  if (!ready) {
    res.set('Retry-After', '5');
  }

  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    ready,
    mode: 'readiness',
    service: 'alumnex-backend',
    instance: process.env.RENDER_SERVICE_NAME || process.env.RENDER_EXTERNAL_URL || os.hostname(),
    uptimeSeconds: Math.round(process.uptime()),
    dependencies: {
      mongodb: {
        status: ready ? 'operational' : (dbDiag.readyState === 2 ? 'degraded' : 'critical'),
        ...dbDiag
      }
    },
    timestamp: new Date().toISOString()
  });
});

app.get('/api/health', async (req, res) => {
  const mongoState = mongoose.connection.readyState;
  const mongoHealthy = mongoState === 1;
  const dbDiag = getDbDiagnostics();
  const mem = process.memoryUsage();
  const os = require('os');
  const isLivenessOnly = req.query.mode === 'live' || req.query.mode === 'liveness';

  if (isLivenessOnly) {
    return res.status(200).json({
      ...buildLivenessPayload(),
      dependencies: {
        mongodb: { status: mongoHealthy ? 'healthy' : 'failing', readyState: mongoState }
      }
    });
  }

  const { redisStats, coordStats } = await getHealthDependencies(req.query.fresh === 'true');

  const callsModule = require('./routes/calls');
  const webrtc = typeof callsModule.getWebRtcReadiness === 'function' ? callsModule.getWebRtcReadiness() : null;

  const singleInstanceMode = process.env.SINGLE_INSTANCE_MODE === 'true';
  const multiInstanceCoordinated = Boolean(
    coordStats?.sharedConfigured &&
    coordStats?.crossInstanceCoordinated &&
    coordStats?.writable !== false &&
    !coordStats?.permissionDenied
  );
  const redisRequiredAndFailing = Boolean(
    redisStats?.status === 'failing' && !singleInstanceMode
  );
  const coordRequiredAndFailing = Boolean(
    coordStats?.sharedConfigured &&
    !singleInstanceMode &&
    (coordStats?.status === 'failing' || coordStats?.status === 'degraded' || coordStats?.permissionDenied || coordStats?.writable === false)
  );
  const coordinationDegraded = !mongoHealthy
    || redisRequiredAndFailing
    || coordRequiredAndFailing
    || (process.env.NODE_ENV === 'production' && !singleInstanceMode && !multiInstanceCoordinated);

  const overallStatus = !mongoHealthy
    ? 'degraded'
    : (coordinationDegraded ? 'degraded' : 'ok');

  res.status(200).json({
    status: overallStatus,
    ready: mongoHealthy,
    coordinationStatus: singleInstanceMode ? 'single-instance' : (multiInstanceCoordinated ? 'healthy' : 'degraded'),
    service: 'alumnex-backend',
    instance: process.env.RENDER_SERVICE_NAME || process.env.RENDER_EXTERNAL_URL || os.hostname(),
    externalUrl: process.env.RENDER_EXTERNAL_URL || null,
    uptime: process.uptime(),
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    memory: {
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      heapTotalMb: Math.round(mem.heapTotal / (1024 * 1024))
    },
    dependencies: {
      mongodb: {
        status: mongoHealthy ? 'healthy' : 'failing',
        classification: mongoHealthy ? 'operational' : (dbDiag.readyState === 2 ? 'degraded' : 'critical'),
        ...dbDiag
      },
      redis: redisStats,
      coordinationRedis: coordStats,
      socketioAdapter: coordStats?.adapter || null,
      presence: coordStats?.presence || null,
      webrtcTurn: webrtc?.turn || null,
      livekitSfu: webrtc?.livekit || null,
      webrtcTelemetry: webrtc?.telemetry || null
    },
    timestamp: new Date().toISOString()
  });
});

app.get('/api/csrf-token', (req, res) => {
  const token = req.cookies['XSRF-TOKEN'] || res.getHeader('X-CSRF-Token');
  res.json({ success: true, csrfToken: token });
});

// User-safe Error handling middleware with admin diagnostic logging
app.use(require('./middleware/errorHandler').globalErrorHandler);

// Prevent unhandled promise rejections from crashing the server
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

// 404 handler
// This matches everything else. It must stay at the very bottom.
app.use('*', (req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

const PORT = process.env.PORT || 5000;

// Respect Render free-tier idle-sleep by default. Only opt in when ENABLE_SELF_PING=true.
if (process.env.RENDER_EXTERNAL_URL && process.env.ENABLE_SELF_PING === 'true') {
  const https = require('https');
  const PING_INTERVAL = 14 * 60 * 1000; // 14 minutes

  const selfPingTimer = setInterval(() => {
    https.get(`${process.env.RENDER_EXTERNAL_URL}/api/health?mode=live`, (resp) => {
      resp.resume();
    }).on("error", (err) => {
      console.error("[Self-Ping] Keep-awake ping failed: " + err.message);
    });
  }, PING_INTERVAL);
  if (typeof selfPingTimer.unref === 'function') selfPingTimer.unref();
  console.log(`[Self-Ping] Mechanism explicitly enabled for ${process.env.RENDER_EXTERNAL_URL}`);
}

if (process.env.NODE_ENV !== 'test') {
  // Initialize cron jobs
  require('./jobs/engagementCron')();
  require('./jobs/activityReminderCron')();
  require('./jobs/calendarWatchRenewalCron')();
  
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
  });
}

module.exports = { app, server, io };