/**
 * Controlled Socket.IO connection & presence load test (Phase 9).
 *
 * SAFETY: Defaults to local http://127.0.0.1:5000 and refuses to run against
 * *.onrender.com hosts unless ALLOW_NON_LOCAL_TARGET=true is explicitly set.
 *
 * Usage (from repo root, uses frontend's installed socket.io-client if resolved):
 *   node scripts/load/socket-load.js --target=http://127.0.0.1:5000 --clients=50 --duration=30
 *   AUTH_TOKEN=<test-jwt> node scripts/load/socket-load.js --clients=100 --duration=45
 */

const path = require('path');

let io;
try {
  ({ io } = require('socket.io-client'));
} catch {
  ({ io } = require(path.resolve(__dirname, '../../frontend/node_modules/socket.io-client')));
}

function getArg(name, fallback) {
  const prefix = `--${name}=`;
  const match = process.argv.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
}

const TARGET_URL = String(getArg('target', process.env.BASE_URL || 'http://127.0.0.1:5000')).replace(/\/+$/, '');
const CLIENT_COUNT = Math.max(1, Math.min(1000, Number(getArg('clients', 50)) || 50));
const DURATION_SEC = Math.max(5, Math.min(300, Number(getArg('duration', 30)) || 30));
const RAMP_DELAY_MS = Math.max(10, Number(getArg('rampMs', 50)) || 50);
const AUTH_TOKEN = process.env.AUTH_TOKEN || '';
const ALLOW_REMOTE = process.env.ALLOW_NON_LOCAL_TARGET === 'true';

if (/\.onrender\.com/i.test(TARGET_URL) && !ALLOW_REMOTE) {
  console.error(
    `Refusing to run Socket.IO load test against Render host (${TARGET_URL}). ` +
    'Target a local or staging server, or pass ALLOW_NON_LOCAL_TARGET=true with explicit approval.'
  );
  process.exit(1);
}

const sockets = [];
const connectLatenciesMs = [];
let connected = 0;
let connectErrors = 0;
let disconnected = 0;

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function run() {
  console.log(`[SocketLoad] target=${TARGET_URL} clients=${CLIENT_COUNT} duration=${DURATION_SEC}s rampMs=${RAMP_DELAY_MS}`);

  for (let i = 0; i < CLIENT_COUNT; i++) {
    const start = Date.now();
    const socket = io(TARGET_URL, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 10000,
      auth: AUTH_TOKEN ? { token: AUTH_TOKEN } : undefined
    });

    socket.on('connect', () => {
      connected += 1;
      connectLatenciesMs.push(Date.now() - start);
    });
    socket.on('connect_error', () => {
      connectErrors += 1;
    });
    socket.on('disconnect', () => {
      disconnected += 1;
    });

    sockets.push(socket);
    await new Promise((r) => setTimeout(r, RAMP_DELAY_MS));
  }

  console.log(`[SocketLoad] ramp complete; holding for ${DURATION_SEC}s...`);
  await new Promise((r) => setTimeout(r, DURATION_SEC * 1000));

  for (const s of sockets) s.disconnect();

  connectLatenciesMs.sort((a, b) => a - b);
  const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  console.log(JSON.stringify({
    target: TARGET_URL,
    requestedClients: CLIENT_COUNT,
    connected,
    connectErrors,
    disconnected,
    errorRatePercent: Number(((connectErrors / CLIENT_COUNT) * 100).toFixed(2)),
    connectLatencyMs: {
      p50: percentile(connectLatenciesMs, 50),
      p95: percentile(connectLatenciesMs, 95),
      p99: percentile(connectLatenciesMs, 99)
    },
    generatorRssMb: rssMb
  }, null, 2));
}

run().catch((err) => {
  console.error('[SocketLoad] fatal error:', err.message);
  for (const s of sockets) s.disconnect();
  process.exit(1);
});
