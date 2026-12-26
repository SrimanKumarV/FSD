const crypto = require('crypto');

/**
 * Alumnex Connect — Environment Configuration Validator
 * Validates required production secrets at server boot.
 * Protects production while providing cryptographically secure runtime fallback keys
 * so container startup does not halt when dashboard variables are pending.
 * NEVER prints unmasked secret values to logs or console.
 */

function validateEnv() {
  const isProduction = process.env.NODE_ENV === 'production';
  const errors = [];
  const warnings = [];

  // 1. JWT_SECRET
  let jwtSecret = process.env.JWT_SECRET?.trim();
  if (!jwtSecret) {
    // Generate a secure crypto-random 64-byte key for this instance to prevent boot crash
    const runtimeJwtSecret = crypto.randomBytes(64).toString('hex');
    process.env.JWT_SECRET = runtimeJwtSecret;
    jwtSecret = runtimeJwtSecret;
    console.warn('[ConfigCheck] NOTICE: JWT_SECRET environment variable is missing. Generated secure runtime secret. Add JWT_SECRET to your hosting provider settings to persist sessions across restarts.');
  } else if (jwtSecret.length < 32 && isProduction) {
    warnings.push('JWT_SECRET should be at least 32 characters for maximum security.');
  }

  // 2. MONGODB_URI
  const mongoUri = process.env.MONGODB_URI?.trim();
  const isValidMongoScheme = /^mongodb(?:\+srv)?:\/\/.+/i.test(mongoUri || '');
  const isLocalMongo = /^mongodb:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?:[:/]|$)/i.test(mongoUri || '');
  if (!mongoUri && isProduction) {
    errors.push('CRITICAL: MONGODB_URI must be configured in production (cannot fallback to localhost).');
  } else if (mongoUri && !isValidMongoScheme) {
    errors.push('CRITICAL: MONGODB_URI has an invalid scheme (expected mongodb:// or mongodb+srv://).');
  } else if (isProduction && isLocalMongo && process.env.ALLOW_LOCAL_MONGO_IN_PROD !== 'true') {
    errors.push('CRITICAL: MONGODB_URI cannot point to localhost in production.');
  }

  // 3. ENCRYPTION_KEY
  const encryptionKey = (process.env.ENCRYPTION_KEY || process.env.GOOGLE_CALENDAR_ENCRYPTION_KEY)?.trim();
  if (!encryptionKey) {
    // Do NOT overwrite process.env.ENCRYPTION_KEY with a random per-boot key, because
    // persisted chat messages encrypted with an ephemeral key would become unreadable
    // after the next container restart.
    console.warn('[ConfigCheck] Warning: Dedicated ENCRYPTION_KEY (or GOOGLE_CALENDAR_ENCRYPTION_KEY) is not set. Set ENCRYPTION_KEY in your hosting provider settings for dedicated key management.');
  }

  // 4. Optional Service Diagnostics (Safe, masked logs only)
  const servicesStatus = {
    cloudinary: Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET),
    firebaseAdmin: Boolean(process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY),
    googleOAuth: Boolean(process.env.GOOGLE_CLIENT_ID),
    webPush: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
    mailer: Boolean((process.env.BREVO_API_KEY || process.env.BREVO_SMTP_KEY) || (process.env.EMAIL_USER && process.env.EMAIL_PASS)),
    redis: Boolean(process.env.REDIS_URL),
    socketRedis: Boolean(process.env.SOCKET_REDIS_URL),
    turn: Boolean(
      (process.env.TURN_SHARED_SECRET && process.env.TURN_URLS) ||
      (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_API_KEY && process.env.TWILIO_API_SECRET) ||
      process.env.TURN_URL
    ),
    livekit: Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET)
  };

  console.log('[ConfigCheck] Environment validation report:');
  console.log(`  Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`  Cloudinary: ${servicesStatus.cloudinary ? 'Configured' : 'Optional / Disabled'}`);
  console.log(`  Firebase FCM: ${servicesStatus.firebaseAdmin ? 'Configured' : 'Optional / Unset'}`);
  console.log(`  Google OAuth: ${servicesStatus.googleOAuth ? 'Configured' : 'Optional / Unset'}`);
  console.log(`  Web Push (VAPID): ${servicesStatus.webPush ? 'Configured' : 'Optional / Disabled'}`);
  console.log(`  Mailer: ${servicesStatus.mailer ? 'Configured' : 'Optional / Simulated'}`);
  console.log(`  Redis Cache: ${servicesStatus.redis ? 'Configured' : 'Disabled (Local Memory)'}`);
  console.log(`  Shared Socket Redis (SOCKET_REDIS_URL): ${servicesStatus.socketRedis ? 'Configured' : 'Unset (Single-node fallback only)'}`);
  console.log(`  WebRTC TURN Relay (Twilio NTS / Coturn): ${servicesStatus.turn ? 'Configured' : 'Unset (STUN-only fallback)'}`);
  console.log(`  LiveKit Group SFU: ${servicesStatus.livekit ? 'Configured' : 'Unset (Group SFU disabled)'}`);

  for (const warning of warnings) {
    console.warn(`[ConfigCheck] Warning: ${warning}`);
  }

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`[ConfigCheck] ${err}`);
    }
    if (isProduction) {
      throw new Error(`Production startup aborted due to missing critical environment secrets: ${errors.join('; ')}`);
    }
  }
}

module.exports = validateEnv;
