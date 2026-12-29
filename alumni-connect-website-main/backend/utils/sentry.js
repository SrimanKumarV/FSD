const Sentry = require('@sentry/node');

const SENSITIVE_HEADER_KEYS = ['authorization', 'cookie', 'x-csrf-token', 'x-xsrf-token'];
const SENSITIVE_FIELD_RE = /(password|token|mongodb_uri|encryption_key|jwt_secret|secret|private_key)/i;
const MONGO_URI_RE = /mongodb(?:\+srv)?:\/\/[^@\s]+@/gi;

let sentryInitialized = false;

function scrubObject(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(scrubObject);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_FIELD_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else if (typeof v === 'string') {
      out[k] = v.replace(MONGO_URI_RE, 'mongodb://[REDACTED]@');
    } else if (v && typeof v === 'object') {
      out[k] = scrubObject(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function scrubSentryEvent(event) {
  if (!event || typeof event !== 'object') return event;

  if (event.request) {
    if (event.request.headers && typeof event.request.headers === 'object') {
      const cleanHeaders = {};
      for (const [hk, hv] of Object.entries(event.request.headers)) {
        cleanHeaders[hk] = SENSITIVE_HEADER_KEYS.includes(hk.toLowerCase()) ? '[REDACTED]' : hv;
      }
      event.request.headers = cleanHeaders;
    }
    if ('cookies' in event.request) event.request.cookies = '[REDACTED]';
    if (event.request.data) event.request.data = scrubObject(event.request.data);
  }

  if (event.extra) event.extra = scrubObject(event.extra);
  if (event.contexts) event.contexts = scrubObject(event.contexts);

  if (event.exception?.values) {
    for (const ex of event.exception.values) {
      if (typeof ex.value === 'string') {
        ex.value = ex.value.replace(MONGO_URI_RE, 'mongodb://[REDACTED]@');
      }
    }
  }

  return event;
}

function initBackendSentry() {
  const dsn = String(process.env.SENTRY_DSN || '').trim();
  if (!dsn || process.env.NODE_ENV === 'test' || sentryInitialized) {
    return false;
  }

  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'production',
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      return scrubSentryEvent(event);
    }
  });
  sentryInitialized = true;
  return true;
}

function captureBackendException(err, context = {}) {
  if (!sentryInitialized || !err) return;
  Sentry.captureException(err, { extra: scrubObject(context) });
}

module.exports = {
  initBackendSentry,
  captureBackendException,
  scrubSentryEvent,
  isSentryInitialized: () => sentryInitialized
};
