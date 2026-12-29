const { initBackendSentry, scrubSentryEvent, isSentryInitialized } = require('../utils/sentry');

describe('Guarded Sentry Initialization & PII/Secret Scrubbing', () => {
  test('remains completely inert when SENTRY_DSN is empty or NODE_ENV is test', () => {
    const prevDsn = process.env.SENTRY_DSN;
    delete process.env.SENTRY_DSN;
    expect(initBackendSentry()).toBe(false);
    expect(isSentryInitialized()).toBe(false);
    if (prevDsn !== undefined) process.env.SENTRY_DSN = prevDsn;
  });

  test('scrubs Authorization, Cookie, X-CSRF-Token, password, token, MONGODB_URI, and ENCRYPTION_KEY', () => {
    const dirty = {
      request: {
        headers: {
          Authorization: 'Bearer secret-jwt',
          Cookie: 'token=abc',
          'X-CSRF-Token': 'csrf-123',
          'Content-Type': 'application/json'
        },
        cookies: { token: 'abc' },
        data: {
          password: 'Password123!',
          token: 'secret-tok',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/db',
          ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
          safeField: 'hello'
        }
      },
      extra: {
        uri: 'Failed connecting to mongodb+srv://admin:RealPass@cluster0.mongodb.net/db'
      },
      exception: {
        values: [
          { value: 'Error on mongodb://admin:RealPass@host:27017/db' }
        ]
      }
    };

    const clean = scrubSentryEvent(dirty);
    expect(clean.request.headers.Authorization).toBe('[REDACTED]');
    expect(clean.request.headers.Cookie).toBe('[REDACTED]');
    expect(clean.request.headers['X-CSRF-Token']).toBe('[REDACTED]');
    expect(clean.request.headers['Content-Type']).toBe('application/json');
    expect(clean.request.cookies).toBe('[REDACTED]');
    expect(clean.request.data.password).toBe('[REDACTED]');
    expect(clean.request.data.token).toBe('[REDACTED]');
    expect(clean.request.data.MONGODB_URI).toBe('[REDACTED]');
    expect(clean.request.data.ENCRYPTION_KEY).toBe('[REDACTED]');
    expect(clean.request.data.safeField).toBe('hello');
    expect(clean.extra.uri).not.toContain('RealPass');
    expect(clean.exception.values[0].value).not.toContain('RealPass');
  });
});
