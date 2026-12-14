import { getSafeExternalUrl } from '../safeUrl';

describe('getSafeExternalUrl security utility', () => {
  it('allows valid https, http, and single-slash relative URLs', () => {
    expect(getSafeExternalUrl('https://github.com/SrimanKumarV/FSD')).toBe('https://github.com/SrimanKumarV/FSD');
    expect(getSafeExternalUrl('http://localhost:3000/docs')).toBe('http://localhost:3000/docs');
    expect(getSafeExternalUrl('/profile/123')).toBe('/profile/123');
  });

  it('blocks dangerous URI schemes (javascript, data, vbscript, file, protocol-relative)', () => {
    expect(getSafeExternalUrl(['java', 'script:alert(1)'].join(''))).toBeNull();
    expect(getSafeExternalUrl('  JAVASCRIPT:alert(document.cookie)  ')).toBeNull();
    expect(getSafeExternalUrl('java\tscript:alert(1)')).toBeNull();
    expect(getSafeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(getSafeExternalUrl('vbscript:msgbox(1)')).toBeNull();
    expect(getSafeExternalUrl('file:///etc/passwd')).toBeNull();
    expect(getSafeExternalUrl('//evil.example.com/phish')).toBeNull();
  });

  it('handles mailto and ensureProtocol options strictly', () => {
    expect(getSafeExternalUrl('mailto:user@example.com')).toBeNull();
    expect(getSafeExternalUrl('mailto:user@example.com', { allowMailto: true })).toBe('mailto:user@example.com');
    expect(getSafeExternalUrl('alumnex.dev', { ensureProtocol: true })).toBe('https://alumnex.dev');
    expect(getSafeExternalUrl(['java', 'script:alert(1)'].join(''), { ensureProtocol: true })).toBeNull();
  });

  it('returns null for empty or non-string values', () => {
    expect(getSafeExternalUrl('')).toBeNull();
    expect(getSafeExternalUrl('   ')).toBeNull();
    expect(getSafeExternalUrl(null)).toBeNull();
    expect(getSafeExternalUrl(undefined)).toBeNull();
    expect(getSafeExternalUrl(12345)).toBeNull();
  });
});
