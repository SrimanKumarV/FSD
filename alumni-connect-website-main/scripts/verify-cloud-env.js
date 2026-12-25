#!/usr/bin/env node
/**
 * Alumnex Connect — Cloud Environment & Connectivity Verifier
 *
 * Checks runtime versions, installed dependencies, optional service env var
 * presence (never prints values), and independently probes MongoDB / Redis
 * connectivity when URIs are configured.
 *
 * Usage:
 *   node scripts/verify-cloud-env.js
 *   node scripts/verify-cloud-env.js --probe
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.join(ROOT, 'frontend');
const PROBE = process.argv.includes('--probe');

const envPath = path.join(BACKEND, '.env');
if (fs.existsSync(envPath)) {
  try {
    require(path.join(BACKEND, 'node_modules', 'dotenv')).config({ path: envPath });
  } catch {
    // dotenv not yet installed; reported below
  }
}

function checkDir(label, dir) {
  const pkg = fs.existsSync(path.join(dir, 'package.json'));
  const nm = fs.existsSync(path.join(dir, 'node_modules'));
  const status = pkg && nm ? 'OK' : 'MISSING';
  console.log(`  [${status}] ${label}: package.json=${pkg}, node_modules=${nm}`);
  return pkg && nm;
}

function checkEnvPresence(name) {
  const present = Boolean(process.env[name] && String(process.env[name]).trim());
  console.log(`  [${present ? 'SET' : 'UNSET'}] ${name}`);
  return present;
}

async function probeMongo() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    console.log('  [SKIP] MongoDB: MONGODB_URI unset (tests use mongodb-memory-server)');
    return;
  }
  let mongoose;
  try {
    mongoose = require(path.join(BACKEND, 'node_modules', 'mongoose'));
  } catch {
    console.log('  [SKIP] MongoDB: backend mongoose dependency missing');
    return;
  }
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 4000, family: 4 });
    await mongoose.connection.db.admin().ping();
    console.log('  [OK] MongoDB: connected and ping succeeded');
  } catch (err) {
    console.log(`  [FAIL] MongoDB: unreachable (${err.name}: ${err.message})`);
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}

async function probeRedis(envName) {
  const raw = (process.env[envName] || '').trim();
  if (!raw) {
    console.log(`  [SKIP] ${envName}: unset (in-memory fallback active in dev/test)`);
    return;
  }
  let createClient;
  try {
    ({ createClient } = require(path.join(BACKEND, 'node_modules', 'redis')));
  } catch {
    console.log(`  [SKIP] ${envName}: backend redis dependency missing`);
    return;
  }
  const client = createClient({
    url: raw,
    socket: { connectTimeout: 4000, reconnectStrategy: false }
  });
  client.on('error', () => {});
  try {
    await client.connect();
    const pong = await client.ping();
    console.log(`  [OK] ${envName}: connected (PING -> ${pong})`);
  } catch (err) {
    console.log(`  [FAIL] ${envName}: unreachable (${err.message})`);
  } finally {
    await client.quit().catch(() => {});
  }
}

async function main() {
  console.log('=== Alumnex Connect Cloud Environment Check ===');
  console.log(`Node.js: ${process.version}`);

  console.log('\nDependencies:');
  const okRoot = checkDir('root', ROOT);
  const okBackend = checkDir('backend', BACKEND);
  const okFrontend = checkDir('frontend', FRONTEND);

  console.log('\nEnvironment files:');
  console.log(`  backend/.env: ${fs.existsSync(envPath) ? 'present' : 'absent (optional for dev/test)'}`);
  console.log(`  frontend/.env: ${fs.existsSync(path.join(FRONTEND, '.env')) ? 'present' : 'absent (optional for dev/test)'}`);

  console.log('\nEnvironment variables (presence only, values never printed):');
  [
    'MONGODB_URI',
    'REDIS_URL',
    'SOCKET_REDIS_URL',
    'JWT_SECRET',
    'ENCRYPTION_KEY',
    'CLOUDINARY_CLOUD_NAME',
    'GOOGLE_CLIENT_ID',
    'LIVEKIT_URL',
    'TWILIO_ACCOUNT_SID',
    'VAPID_PUBLIC_KEY',
    'FIREBASE_PROJECT_ID'
  ].forEach(checkEnvPresence);

  if (PROBE) {
    console.log('\nConnectivity probes:');
    await probeMongo();
    await probeRedis('REDIS_URL');
    await probeRedis('SOCKET_REDIS_URL');
  } else {
    console.log('\nTip: run with --probe to test MongoDB and Redis connectivity when configured.');
  }

  if (!okRoot || !okBackend || !okFrontend) {
    console.error('\nOne or more dependency directories are missing. Run the install command from .agents/environment.json.');
    process.exitCode = 1;
  } else {
    console.log('\nEnvironment check passed.');
  }
}

main().catch((err) => {
  console.error('Environment check error:', err.message);
  process.exit(1);
});
