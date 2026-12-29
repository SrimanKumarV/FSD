import * as Sentry from '@sentry/react';

const SENSITIVE_HEADER_KEYS = ['authorization', 'cookie', 'x-csrf-token', 'x-xsrf-token'];
const SENSITIVE_FIELD_RE = /(password|token|mongodb_uri|encryption_key|jwt_secret|secret)/i;

let initialized = false;

function scrubValue(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(scrubValue);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_FIELD_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = scrubValue(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function scrubFrontendEvent(event) {
  if (!event || typeof event !== 'object') return event;
  if (event.request?.headers && typeof event.request.headers === 'object') {
    const cleanHeaders = {};
    for (const [hk, hv] of Object.entries(event.request.headers)) {
      cleanHeaders[hk] = SENSITIVE_HEADER_KEYS.includes(hk.toLowerCase()) ? '[REDACTED]' : hv;
    }
    event.request.headers = cleanHeaders;
  }
  if (event.request?.cookies) event.request.cookies = '[REDACTED]';
  if (event.request?.data) event.request.data = scrubValue(event.request.data);
  if (event.extra) event.extra = scrubValue(event.extra);
  return event;
}

export function initFrontendSentry() {
  const dsn = (process.env.REACT_APP_SENTRY_DSN || '').trim();
  if (!dsn || process.env.NODE_ENV === 'test' || initialized) {
    return false;
  }

  Sentry.init({
    dsn,
    environment: process.env.REACT_APP_SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'production',
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      return scrubFrontendEvent(event);
    }
  });
  initialized = true;
  return true;
}
