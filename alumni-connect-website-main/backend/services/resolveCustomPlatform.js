const dns = require('node:dns/promises');
const net = require('node:net');
const cheerio = require('cheerio');

const FETCH_TIMEOUT_MS = 5000;
const FEED_PROBE_TIMEOUT_MS = 2500;
const MAX_RESPONSE_BYTES = 512 * 1024; // 512 KB
const MAX_REDIRECTS = 5;

class SsrfBlockedError extends Error {
  constructor(message, code = 'SSRF_BLOCKED') {
    super(message);
    this.name = 'SsrfBlockedError';
    this.code = code;
    this.status = 400;
  }
}

function isBlockedIpv4(ip) {
  const parts = String(ip).split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isBlockedIpv6(rawIp) {
  const cleaned = String(rawIp || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .split('%')[0]
    .trim();

  if (!cleaned) return true;
  if (cleaned === '::' || cleaned === '::1') return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (cleaned.startsWith('::ffff:')) {
    const tail = cleaned.slice(7);
    if (net.isIPv4(tail)) {
      return isBlockedIpv4(tail);
    }
    const hexParts = tail.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedIpv4(ipv4);
      }
    }
  }

  // Expand first hextet to check fc00::/7, fe80::/10, ff00::/8
  const firstSegment = cleaned.split(':')[0];
  if (firstSegment) {
    const firstWord = parseInt(firstSegment, 16);
    if (!Number.isNaN(firstWord)) {
      if ((firstWord & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
      if ((firstWord & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
      if ((firstWord & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    }
  }

  return false;
}

function isBlockedIpAddress(ip) {
  const cleaned = String(ip || '').replace(/^\[|\]$/g, '').split('%')[0].trim();
  const family = net.isIP(cleaned);
  if (family === 4) return isBlockedIpv4(cleaned);
  if (family === 6) return isBlockedIpv6(cleaned);
  return true;
}

/**
 * Validates URL syntax, protocol, and DNS resolution against private/reserved IP ranges.
 * Never returns without throwing SsrfBlockedError on unsafe targets.
 */
async function validateSafeUrl(rawUrl, { lookupFn = dns.lookup } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new SsrfBlockedError('Please provide a valid http or https URL.', 'INVALID_URL');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new SsrfBlockedError('Only http:// and https:// URLs are supported.', 'INVALID_URL');
  }

  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError('URLs with embedded credentials are not allowed.', 'SSRF_BLOCKED');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new SsrfBlockedError('Local and internal hostnames are not allowed.', 'SSRF_BLOCKED');
  }

  // Literal IP check before DNS
  const strippedHost = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(strippedHost)) {
    if (isBlockedIpAddress(strippedHost)) {
      throw new SsrfBlockedError('Private, loopback, and metadata IP addresses are blocked.', 'SSRF_BLOCKED');
    }
    return { parsed, domain: strippedHost };
  }

  let addresses;
  try {
    addresses = await lookupFn(strippedHost, { all: true });
  } catch {
    throw new SsrfBlockedError(`Could not resolve domain "${strippedHost}".`, 'DNS_RESOLUTION_FAILED');
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new SsrfBlockedError(`Could not resolve domain "${strippedHost}".`, 'DNS_RESOLUTION_FAILED');
  }

  for (const entry of addresses) {
    const addr = typeof entry === 'string' ? entry : entry?.address;
    if (!addr || isBlockedIpAddress(addr)) {
      throw new SsrfBlockedError('Resolved IP address belongs to a blocked private or reserved range.', 'SSRF_BLOCKED');
    }
  }

  return {
    parsed,
    domain: strippedHost.replace(/^www\./, '')
  };
}

async function readResponseWithLimit(response, maxBytes = MAX_RESPONSE_BYTES) {
  const contentLength = Number(response.headers?.get?.('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new Error(`Response exceeded ${maxBytes} byte size cap.`);
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      return text.slice(0, maxBytes);
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Response exceeded ${maxBytes} byte size cap.`);
      }
      chunks.push(Buffer.from(value));
    }
  }

  return Buffer.concat(chunks).toString('utf8');
}

async function safeFetch(rawUrl, { timeoutMs = FETCH_TIMEOUT_MS, lookupFn = dns.lookup, fetchFn = globalThis.fetch } = {}) {
  let currentUrl = rawUrl;
  let validated = await validateSafeUrl(currentUrl, { lookupFn });

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response;
    try {
      response = await fetchFn(validated.parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'AlumnexConnectBot/1.0 (+https://alumnex.connect)',
          Accept: 'text/html,application/xhtml+xml,application/xml,application/rss+xml,application/atom+xml;q=0.9,*/*;q=0.8'
        }
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers?.get?.('location');
      if (!location) {
        throw new Error(`Redirect (${response.status}) missing Location header.`);
      }
      const nextUrl = new URL(location, validated.parsed).toString();
      validated = await validateSafeUrl(nextUrl, { lookupFn });
      currentUrl = nextUrl;
      continue;
    }

    if (!response.ok) {
      const err = new Error(`Remote server returned HTTP ${response.status}`);
      err.httpStatus = response.status;
      throw err;
    }

    const body = await readResponseWithLimit(response, MAX_RESPONSE_BYTES);
    const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
    return {
      finalUrl: validated.parsed.toString(),
      domain: validated.domain,
      contentType,
      body
    };
  }

  throw new Error('Too many redirects while resolving custom platform URL.');
}

function isFeedResponse(contentType = '', body = '') {
  if (contentType.includes('rss') || contentType.includes('atom') || contentType.includes('xml')) {
    const trimmed = body.trim().slice(0, 500).toLowerCase();
    if (trimmed.includes('<rss') || trimmed.includes('<feed') || trimmed.includes('<rdf:rdf')) {
      return true;
    }
  }
  const head = body.trim().slice(0, 500).toLowerCase();
  return head.startsWith('<?xml') && (head.includes('<rss') || head.includes('<feed'));
}

function deriveHandleFromUrl(parsedUrl) {
  const segments = String(parsedUrl.pathname || '')
    .split('/')
    .map(s => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return null;
  const candidate = segments[segments.length - 1].replace(/^@/, '');
  if (candidate && candidate.length <= 64 && !/\.(html|php|xml|json)$/i.test(candidate)) {
    return candidate;
  }
  return null;
}

function toAbsoluteSafeUrl(candidate, baseUrl) {
  if (!candidate || typeof candidate !== 'string') return null;
  try {
    const abs = new URL(candidate.trim(), baseUrl);
    if (['http:', 'https:'].includes(abs.protocol)) {
      return abs.toString();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * 4-tier safe custom platform discovery pipeline:
 * 1. Direct RSS/Atom or <link rel="alternate"> / common feed paths -> "rss"
 * 2. OpenGraph / HTML metadata extraction -> "og_profile"
 * 3. Safe manual fallback if remote fetch blocked/failed & allowManualFallback === true -> "manual"
 */
async function resolveCustomPlatform(rawUrl, options = {}) {
  const {
    allowManualFallback = true,
    lookupFn = dns.lookup,
    fetchFn = globalThis.fetch
  } = options;

  // Step 1 & 2: Validate protocol & DNS against SSRF blocklist (never bypassed by manual fallback)
  const initialValidation = await validateSafeUrl(rawUrl, { lookupFn });
  const normalizedUrl = initialValidation.parsed.toString();
  const domain = initialValidation.domain;
  const defaultHandle = deriveHandleFromUrl(initialValidation.parsed);

  try {
    const res = await safeFetch(normalizedUrl, {
      timeoutMs: FETCH_TIMEOUT_MS,
      lookupFn,
      fetchFn
    });

    // Case A: Submitted URL is already an RSS/Atom feed
    if (isFeedResponse(res.contentType, res.body)) {
      const $xml = cheerio.load(res.body, { xmlMode: true });
      const feedTitle = $xml('channel > title').first().text().trim() || $xml('feed > title').first().text().trim() || null;
      const feedDesc = $xml('channel > description').first().text().trim() || $xml('feed > subtitle').first().text().trim() || null;
      return {
        profileUrl: normalizedUrl,
        domain: res.domain,
        connectorType: 'rss',
        feedUrl: res.finalUrl,
        syncStatus: 'active',
        metadata: {
          handle: defaultHandle,
          title: feedTitle,
          avatar: null,
          description: feedDesc ? feedDesc.slice(0, 300) : null,
          favicon: `${initialValidation.parsed.origin}/favicon.ico`,
          verified: true
        }
      };
    }

    // Parse HTML for <link rel="alternate"> and OpenGraph/meta tags
    const $ = cheerio.load(res.body);
    const ogTitle = $('meta[property="og:title"]').attr('content')?.trim() || $('title').first().text().trim() || null;
    const ogImage = toAbsoluteSafeUrl($('meta[property="og:image"]').attr('content'), res.finalUrl);
    const ogDescription = (
      $('meta[property="og:description"]').attr('content') ||
      $('meta[name="description"]').attr('content') ||
      ''
    ).trim() || null;
    const faviconHref = $('link[rel="icon"]').attr('href') || $('link[rel="shortcut icon"]').attr('href') || '/favicon.ico';
    const favicon = toAbsoluteSafeUrl(faviconHref, res.finalUrl);

    const metadata = {
      handle: defaultHandle,
      title: ogTitle ? ogTitle.slice(0, 160) : null,
      avatar: ogImage,
      description: ogDescription ? ogDescription.slice(0, 300) : null,
      favicon,
      verified: Boolean(ogTitle)
    };

    // Case B: <link rel="alternate" type="application/rss+xml|application/atom+xml">
    const alternateFeedHref = $(
      'link[rel="alternate"][type*="rss+xml"], link[rel="alternate"][type*="atom+xml"]'
    ).first().attr('href');
    const discoveredFeedUrl = toAbsoluteSafeUrl(alternateFeedHref, res.finalUrl);
    if (discoveredFeedUrl) {
      await validateSafeUrl(discoveredFeedUrl, { lookupFn });
      return {
        profileUrl: normalizedUrl,
        domain: res.domain,
        connectorType: 'rss',
        feedUrl: discoveredFeedUrl,
        syncStatus: 'active',
        metadata
      };
    }

    // Case C: Probe common feed endpoints on same origin
    const commonPaths = ['/feed', '/rss.xml', '/atom.xml'];
    for (const path of commonPaths) {
      const candidateFeed = `${initialValidation.parsed.origin}${path}`;
      try {
        const probeRes = await safeFetch(candidateFeed, {
          timeoutMs: FEED_PROBE_TIMEOUT_MS,
          lookupFn,
          fetchFn
        });
        if (isFeedResponse(probeRes.contentType, probeRes.body)) {
          return {
            profileUrl: normalizedUrl,
            domain: res.domain,
            connectorType: 'rss',
            feedUrl: probeRes.finalUrl,
            syncStatus: 'active',
            metadata
          };
        }
      } catch {
        // Ignore non-existent feed path
      }
    }

    // Case D: OpenGraph / profile metadata connector
    return {
      profileUrl: normalizedUrl,
      domain: res.domain,
      connectorType: 'og_profile',
      feedUrl: null,
      syncStatus: 'active',
      metadata
    };
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      throw err;
    }

    if (allowManualFallback) {
      return {
        profileUrl: normalizedUrl,
        domain,
        connectorType: 'manual',
        feedUrl: null,
        syncStatus: 'manual_only',
        metadata: {
          handle: defaultHandle,
          title: null,
          avatar: null,
          description: null,
          favicon: `${initialValidation.parsed.origin}/favicon.ico`,
          verified: false
        },
        warning: err.message
      };
    }

    const failErr = new Error(`Could not connect to ${domain}: ${err.message}`);
    failErr.status = 422;
    throw failErr;
  }
}

module.exports = {
  resolveCustomPlatform,
  validateSafeUrl,
  isBlockedIpAddress,
  isBlockedIpv4,
  isBlockedIpv6,
  SsrfBlockedError
};
