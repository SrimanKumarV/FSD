import {
  isSessionRevocationError,
  triggerFailover,
  getActiveBackendUrl,
} from '../api';

describe('api.js auth revocation & 503 failover cache safeguards', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('isSessionRevocationError treats 401 and explicit revocation 403 codes as logout', () => {
    expect(isSessionRevocationError({ response: { status: 401 } })).toBe(true);
    expect(isSessionRevocationError({ response: { status: 403, data: { code: 'ACCOUNT_SUSPENDED' } } })).toBe(true);
    expect(isSessionRevocationError({ response: { status: 403, data: { code: 'SESSION_REVOKED' } } })).toBe(true);
    expect(isSessionRevocationError({ response: { status: 403, data: { code: 'ADMIN_MFA_REQUIRED' } } })).toBe(true);
  });

  test('isSessionRevocationError ignores transient 403, CSRF mismatch, 503, and network errors', () => {
    expect(isSessionRevocationError({ response: { status: 403, data: { code: 'CSRF_MISMATCH' } } })).toBe(false);
    expect(isSessionRevocationError({ response: { status: 403, data: { message: 'Forbidden' } } })).toBe(false);
    expect(isSessionRevocationError({ response: { status: 503, data: { code: 'DB_UNAVAILABLE' } } })).toBe(false);
    expect(isSessionRevocationError({ message: 'Network Error' })).toBe(false);
  });

  test('triggerFailover evicts failed 503 URL from localStorage without caching untested next URL', () => {
    const failedUrl = getActiveBackendUrl();
    localStorage.setItem('alumnex_last_healthy_backend', failedUrl);

    const nextUrl = triggerFailover(failedUrl);

    expect(nextUrl).not.toBe(failedUrl);
    expect(localStorage.getItem('alumnex_last_healthy_backend')).toBeNull();
  });
});
