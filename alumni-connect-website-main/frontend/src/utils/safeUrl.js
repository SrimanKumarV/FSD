/**
 * Validates user-supplied or third-party URLs before rendering in <a href> or window.open.
 * Blocks dangerous schemes (javascript:, data:, vbscript:, file:) to prevent stored XSS.
 */
export function getSafeExternalUrl(rawUrl, options = {}) {
  const { allowMailto = false, ensureProtocol = false } = options;
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  const trimmed = Array.from(rawUrl)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code > 31 && code !== 127;
    })
    .join('')
    .trim();
  if (!trimmed || trimmed.startsWith('//')) return null;

  // Allow safe relative routes starting with a single slash
  if (trimmed.startsWith('/')) {
    return trimmed;
  }

  let candidate = trimmed;
  if (ensureProtocol && !/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate, 'https://placeholder.local');
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'https:' || proto === 'http:') {
      return candidate;
    }
    if (allowMailto && proto === 'mailto:') {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

export default getSafeExternalUrl;
