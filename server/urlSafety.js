import dns from 'node:dns/promises';
import net from 'node:net';

export const USER_AGENT =
  'PublicWebAssetInspector/1.0 (+open-source; public-assets-only)';

export class PublicAccessError extends Error {
  /**
   * @param {string} message
   * @param {number} statusCode
   * @param {string} code
   */
  constructor(message, statusCode = 400, code = 'INVALID_URL') {
    super(message);
    this.name = 'PublicAccessError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
]);

/**
 * Convert an IPv4 dotted string to an unsigned 32-bit integer.
 * @param {string} ip
 * @returns {number | null}
 */
function ipv4ToUint32(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = ((value << 8) | num) >>> 0;
  }
  return value;
}

/**
 * Check whether an IPv4 address falls inside private, loopback, link-local,
 * CGNAT, documentation, multicast, or reserved ranges.
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateOrReservedIpv4(ip) {
  const num = ipv4ToUint32(ip);
  if (num === null) return true;

  const ranges = [
    [0x00000000, 0xff000000], // 0.0.0.0/8
    [0x0a000000, 0xff000000], // 10.0.0.0/8
    [0x64400000, 0xffc00000], // 100.64.0.0/10 (CGNAT)
    [0x7f000000, 0xff000000], // 127.0.0.0/8 (loopback)
    [0xa9fe0000, 0xffff0000], // 169.254.0.0/16 (link-local / metadata)
    [0xac100000, 0xfff00000], // 172.16.0.0/12
    [0xc0000000, 0xffffff00], // 192.0.0.0/24
    [0xc0000200, 0xffffff00], // 192.0.2.0/24 (TEST-NET-1)
    [0xc0a80000, 0xffff0000], // 192.168.0.0/16
    [0xc6120000, 0xfffe0000], // 198.18.0.0/15
    [0xc6336400, 0xffffff00], // 198.51.100.0/24 (TEST-NET-2)
    [0xcb007100, 0xffffff00], // 203.0.113.0/24 (TEST-NET-3)
    [0xe0000000, 0xe0000000], // 224.0.0.0/3 (multicast & reserved)
  ];

  return ranges.some(([base, mask]) => ((num & mask) >>> 0) === base);
}

/**
 * Expand an IPv6 address into 8 16-bit numeric groups.
 * Handles :: compression and trailing embedded IPv4 notation.
 * @param {string} ip
 * @returns {number[] | null}
 */
function parseIpv6Groups(ip) {
  const withoutZone = ip.split('%')[0].toLowerCase();
  const halves = withoutZone.split('::');
  if (halves.length > 2) return null;

  const parseSide = (side) => {
    if (!side) return [];
    const tokens = side.split(':');
    const groups = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const v4 = ipv4ToUint32(token);
        if (v4 === null) return null;
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        groups.push(parseInt(token, 16));
      }
    }
    return groups;
  };

  const left = parseSide(halves[0]);
  if (left === null) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseSide(halves[1]);
  if (right === null) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...Array(missing).fill(0), ...right];
}

/**
 * Check whether an IPv6 address is private, loopback, link-local, multicast,
 * documentation, unspecified, or IPv4-mapped to a private IPv4 address.
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateOrReservedIpv6(ip) {
  const groups = parseIpv6Groups(ip);
  if (!groups) return true;

  const isZeroPrefix = groups.slice(0, 7).every((g) => g === 0);
  // :: (unspecified) and ::1 (loopback)
  if (isZeroPrefix && (groups[7] === 0 || groups[7] === 1)) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6)
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    const v4 = [
      (groups[6] >>> 8) & 0xff,
      groups[6] & 0xff,
      (groups[7] >>> 8) & 0xff,
      groups[7] & 0xff,
    ].join('.');
    return isPrivateOrReservedIpv4(v4);
  }

  // fc00::/7 (Unique Local Address)
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-Local)
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (Multicast)
  if ((groups[0] & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 (Documentation)
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true;

  return false;
}

/**
 * Check if any IP string (v4 or v6) is private or reserved.
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateOrReservedIp(ip) {
  const cleaned = ip.replace(/^\[|\]$/g, '');
  const version = net.isIP(cleaned);
  if (version === 4) return isPrivateOrReservedIpv4(cleaned);
  if (version === 6) return isPrivateOrReservedIpv6(cleaned);
  return true;
}

/**
 * Parse and validate a user-supplied URL as a public HTTP/HTTPS target.
 * Rejects non-HTTP protocols, credentials, localhost, and private IPs.
 * @param {string} rawUrl
 * @returns {URL}
 */
export function validatePublicHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new PublicAccessError('Please provide a valid URL.', 400, 'EMPTY_URL');
  }

  let trimmed = rawUrl.trim();
  if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new PublicAccessError('Malformed URL syntax.', 400, 'MALFORMED_URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new PublicAccessError(
      `Unsupported protocol "${parsed.protocol}". Only http: and https: are allowed.`,
      400,
      'UNSUPPORTED_PROTOCOL'
    );
  }

  if (parsed.username || parsed.password) {
    throw new PublicAccessError(
      'URLs containing embedded credentials are not allowed.',
      400,
      'CREDENTIALS_NOT_ALLOWED'
    );
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    throw new PublicAccessError('URL is missing a hostname.', 400, 'MISSING_HOST');
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain')
  ) {
    throw new PublicAccessError(
      'Local or internal hostnames cannot be inspected.',
      403,
      'PRIVATE_HOST_BLOCKED'
    );
  }

  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    throw new PublicAccessError(
      'Private, loopback, or reserved IP addresses cannot be inspected.',
      403,
      'PRIVATE_IP_BLOCKED'
    );
  }

  return parsed;
}

/**
 * Resolve DNS for a validated URL and ensure none of its target IPs are private.
 * @param {string} rawUrl
 * @param {(hostname: string, opts: object) => Promise<Array<{address: string}>>} lookupFn
 * @returns {Promise<URL>}
 */
export async function validateAndResolvePublicUrl(
  rawUrl,
  lookupFn = (hostname, opts) => dns.lookup(hostname, opts)
) {
  const parsed = validatePublicHttpUrl(rawUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new PublicAccessError(
        'Private or reserved IP addresses are blocked.',
        403,
        'PRIVATE_IP_BLOCKED'
      );
    }
    return parsed;
  }

  let records;
  try {
    records = await lookupFn(host, { all: true, verbatim: true });
  } catch {
    throw new PublicAccessError(
      `Could not resolve hostname "${host}".`,
      502,
      'DNS_RESOLUTION_FAILED'
    );
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new PublicAccessError(
      `No DNS records found for "${host}".`,
      502,
      'DNS_EMPTY'
    );
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new PublicAccessError(
        `Target host "${host}" resolves to a private or reserved network address.`,
        403,
        'PRIVATE_DNS_BLOCKED'
      );
    }
  }

  return parsed;
}

/**
 * Read a Fetch Response body up to maxBytes, aborting if exceeded.
 * @param {Response} response
 * @param {number} maxBytes
 * @returns {Promise<Uint8Array>}
 */
export async function readLimitedBytes(response, maxBytes) {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new PublicAccessError(
      `Resource size (${contentLength} bytes) exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`,
      413,
      'PAYLOAD_TOO_LARGE'
    );
  }

  if (!response.body) {
    return new Uint8Array(0);
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new PublicAccessError(
        `Resource exceeded the ${Math.round(maxBytes / (1024 * 1024))} MB safety limit while streaming.`,
        413,
        'PAYLOAD_TOO_LARGE'
      );
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

const RESTRICTED_STATUS_CODES = new Set([401, 402, 403, 407, 451]);

/**
 * Fetch a publicly accessible URL with SSRF-checked redirect following,
 * transparent User-Agent, timeout, and no auth/paywall bypass.
 * @param {string} rawUrl
 * @param {object} options
 */
export async function safeFetchPublic(rawUrl, options = {}) {
  const {
    timeoutMs = 15000,
    maxRedirects = 5,
    accept = '*/*',
    extraHeaders = {},
    fetchImpl = globalThis.fetch,
    lookupFn,
  } = options;

  let currentUrl = await validateAndResolvePublicUrl(rawUrl, lookupFn);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response;
    try {
      response = await fetchImpl(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: accept,
          'Accept-Language': 'en-US,en;q=0.9',
          ...extraHeaders,
        },
      });
    } catch (err) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        throw new PublicAccessError(
          `Request timed out after ${Math.round(timeoutMs / 1000)}s.`,
          504,
          'UPSTREAM_TIMEOUT'
        );
      }
      throw new PublicAccessError(
        `Failed to connect to ${currentUrl.hostname}: ${err?.message || 'Network error'}`,
        502,
        'UPSTREAM_FETCH_ERROR'
      );
    }
    clearTimeout(timer);

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new PublicAccessError(
          `Upstream returned redirect (${response.status}) without a Location header.`,
          502,
          'INVALID_REDIRECT'
        );
      }
      const nextRaw = new URL(location, currentUrl).toString();
      currentUrl = await validateAndResolvePublicUrl(nextRaw, lookupFn);
      continue;
    }

    if (RESTRICTED_STATUS_CODES.has(response.status)) {
      throw new PublicAccessError(
        `Target returned HTTP ${response.status}: this resource is access-restricted, gated, or requires authentication. This inspector only reads publicly accessible content and does not bypass access controls.`,
        response.status === 402 ? 402 : 403,
        'RESTRICTED_CONTENT'
      );
    }

    if (!response.ok) {
      throw new PublicAccessError(
        `Upstream server responded with HTTP ${response.status} ${response.statusText || ''}`.trim(),
        response.status >= 400 && response.status < 500 ? response.status : 502,
        'UPSTREAM_HTTP_ERROR'
      );
    }

    return {
      response,
      finalUrl: currentUrl.toString(),
    };
  }

  throw new PublicAccessError(
    `Exceeded maximum redirect limit (${maxRedirects}).`,
    502,
    'TOO_MANY_REDIRECTS'
  );
}

/**
 * Probe headers (Content-Length, Content-Type, Last-Modified) for a public asset URL
 * using HEAD (with SSRF checks) without downloading the body.
 * @param {string} rawUrl
 * @param {object} options
 */
export async function probePublicAssetMetadata(rawUrl, options = {}) {
  const { timeoutMs = 6000, fetchImpl = globalThis.fetch, lookupFn } = options;

  let currentUrl = await validateAndResolvePublicUrl(rawUrl, lookupFn);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response = await fetchImpl(currentUrl.toString(), {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    });

    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      const nextRaw = new URL(response.headers.get('location'), currentUrl).toString();
      currentUrl = await validateAndResolvePublicUrl(nextRaw, lookupFn);
      response = await fetchImpl(currentUrl.toString(), {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT },
      });
    }

    if (!response.ok) {
      return {
        url: rawUrl,
        ok: false,
        status: response.status,
        byteSize: null,
        contentType: null,
        lastModified: null,
      };
    }

    const rawLen = response.headers.get('content-length');
    const byteSize = rawLen !== null && /^\d+$/.test(rawLen) ? Number(rawLen) : null;
    const contentType = (response.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase() || null;

    return {
      url: rawUrl,
      ok: true,
      status: response.status,
      byteSize,
      contentType,
      lastModified: response.headers.get('last-modified') || null,
    };
  } catch {
    return {
      url: rawUrl,
      ok: false,
      status: null,
      byteSize: null,
      contentType: null,
      lastModified: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Detect whether an upstream HTTP response is an anti-bot, WAF, or CAPTCHA challenge
 * gate rather than actual page content.
 * @param {Response} response
 * @param {string} htmlText
 * @returns {{ detected: boolean, provider: string } | null}
 */
export function detectAntiBotChallenge(response, htmlText = '') {
  const wafAction = (response.headers.get('x-amzn-waf-action') || '').toLowerCase();
  const cfMitigated = (response.headers.get('cf-mitigated') || '').toLowerCase();
  const sample = htmlText.slice(0, 12000).toLowerCase();

  if (
    wafAction === 'challenge' ||
    (response.status === 202 &&
      (sample.includes('awswaf.com') || sample.includes('challenge.js')))
  ) {
    return { detected: true, provider: 'AWS WAF anti-bot challenge' };
  }

  if (
    cfMitigated === 'challenge' ||
    sample.includes('challenges.cloudflare.com/turnstile') ||
    (sample.includes('cf-browser-verification') && sample.includes('cloudflare'))
  ) {
    return { detected: true, provider: 'Cloudflare verification challenge' };
  }

  if (
    htmlText.length < 25000 &&
    (sample.includes('/api/captcha') ||
      /<title[^>]*>[^<]*(human verification|verify you are human|just a moment|attention required|robot check)[^<]*<\/title>/i.test(
        sample
      ) ||
      ((sample.includes('g-recaptcha') || sample.includes('h-captcha')) &&
        htmlText.length < 8000)) &&
    !sample.includes('<article') &&
    !sample.includes('<main')
  ) {
    return { detected: true, provider: 'Human verification / CAPTCHA gate' };
  }

  return null;
}
