import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PublicAccessError,
  detectAntiBotChallenge,
  probePublicAssetMetadata,
  readLimitedBytes,
  safeFetchPublic,
  validatePublicHttpUrl,
} from './urlSafety.js';
import {
  buildDirectAssetReport,
  deriveFilename,
  extractPublicAssets,
  getUrlExtension,
  mergeExternalCssIntoReport,
  parseStreamManifest,
  resolvePublicUrl,
} from './extractor.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const MAX_HTML_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_IMPORT_HTML_BYTES = 15 * 1024 * 1024; // 15 MB for saved browser HTML imports
const MAX_CSS_STYLESHEETS = 8;
const MAX_CSS_BYTES = 512 * 1024; // 512 KB per stylesheet
const MAX_TEXT_PREVIEW_BYTES = 1024 * 1024; // 1 MB
const MAX_PREVIEW_MEDIA_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB streaming cap
const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB streaming cap

const EXT_TO_SAFE_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
  ts: 'video/mp2t',
  m4s: 'video/iso.segment',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  aac: 'audio/aac',
  opus: 'audio/opus',
  m3u8: 'application/vnd.apple.mpegurl',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  eot: 'application/vnd.ms-fontobject',
};

const HLS_MIMES = new Set([
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
]);

/**
 * Infer safe media MIME type when an upstream CDN responds with octet-stream.
 * @param {string} rawMime
 * @param {string} finalUrl
 * @returns {string}
 */
function resolveSafePreviewMime(rawMime, finalUrl) {
  const mime = (rawMime || 'application/octet-stream')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const ext = getUrlExtension(finalUrl);
  if (
    mime === 'application/octet-stream' ||
    mime === 'binary/octet-stream' ||
    (ext === 'm3u8' && mime === 'text/plain')
  ) {
    return EXT_TO_SAFE_MIME[ext] || mime;
  }
  return mime;
}

/**
 * Rewrite relative/absolute segment and variant URLs inside an unencrypted HLS playlist
 * so hls.js can play public streams through /api/preview without CORS blocks.
 * @param {string} playlistText
 * @param {string} baseUrl
 * @returns {string}
 */
function rewriteHlsPlaylistForPreview(playlistText, baseUrl) {
  return playlistText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#EXT-X-MAP:') || trimmed.startsWith('#EXT-X-MEDIA:')) {
        return line.replace(/URI="([^"]+)"/i, (full, rawUri) => {
          const resolved = resolvePublicUrl(rawUri, baseUrl);
          return resolved
            ? `URI="/api/preview?url=${encodeURIComponent(resolved)}"`
            : full;
        });
      }
      if (trimmed.startsWith('#')) return line;
      const resolved = resolvePublicUrl(trimmed, baseUrl);
      return resolved ? `/api/preview?url=${encodeURIComponent(resolved)}` : line;
    })
    .join('\n');
}

const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

/**
 * Sanitize a download filename to prevent header injection or path traversal.
 * @param {string | undefined} rawName
 * @param {string} fallbackUrl
 * @returns {string}
 */
export function sanitizeDownloadFilename(rawName, fallbackUrl) {
  const base =
    typeof rawName === 'string' && rawName.trim()
      ? rawName.trim()
      : deriveFilename(fallbackUrl, 'asset');
  const cleaned = path
    .basename(base)
    .replace(/[\r\n"\\/:*?<>|]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 140);
  return cleaned || 'asset';
}

/**
 * Stream a Fetch Response body to an Express Response with a hard byte cap.
 * @param {Response} upstream
 * @param {import('express').Response} res
 * @param {number} maxBytes
 */
async function streamWithLimit(upstream, res, maxBytes) {
  const contentLength = Number(upstream.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await upstream.body?.cancel().catch(() => {});
    throw new PublicAccessError(
      `File size (${Math.round(contentLength / (1024 * 1024))} MB) exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB transfer limit.`,
      413,
      'PAYLOAD_TOO_LARGE'
    );
  }

  if (!upstream.body) {
    res.end();
    return;
  }

  const reader = upstream.body.getReader();
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        if (!res.headersSent) {
          throw new PublicAccessError(
            'Stream exceeded maximum allowed transfer size.',
            413,
            'PAYLOAD_TOO_LARGE'
          );
        }
        res.destroy();
        return;
      }
      const canContinue = res.write(Buffer.from(value));
      if (!canContinue) {
        await new Promise((resolve) => res.once('drain', resolve));
      }
    }
    res.end();
  } catch (err) {
    await reader.cancel().catch(() => {});
    if (!res.headersSent) throw err;
    res.destroy();
  }
}

/**
 * Fetch up to MAX_CSS_STYLESHEETS public linked CSS files via safeFetchPublic and merge fonts/icons/images.
 * Failures on individual stylesheets are ignored so page extraction never aborts.
 * @param {object} report
 * @param {{ fetchImpl: typeof fetch, lookupFn?: Function }} netOpts
 */
async function enrichReportWithExternalCss(report, { fetchImpl, lookupFn }) {
  const cssTargets = (report?.assets?.sourceAssets || [])
    .filter((s) => s?.mimeType === 'text/css' && s?.url)
    .map((s) => s.url)
    .slice(0, MAX_CSS_STYLESHEETS);

  if (cssTargets.length === 0) return report;

  const settled = await Promise.allSettled(
    cssTargets.map(async (cssUrl) => {
      const { response, finalUrl } = await safeFetchPublic(cssUrl, {
        timeoutMs: 4000,
        accept: 'text/css,*/*;q=0.1',
        fetchImpl,
        lookupFn,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      const cType = (response.headers.get('content-type') || '').toLowerCase();
      if (cType && !cType.includes('css') && !cType.includes('text/plain')) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      const bytes = await readLimitedBytes(response, MAX_CSS_BYTES);
      const cssText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      return { url: finalUrl, cssText };
    })
  );

  const cssEntries = settled
    .filter((r) => r.status === 'fulfilled' && r.value?.cssText)
    .map((r) => r.value);

  return mergeExternalCssIntoReport(report, cssEntries);
}

/**
 * Create the Express application with optional dependency injection for tests.
 * @param {object} options
 * @returns {import('express').Express}
 */
export function createApp(options = {}) {
  const { fetchImpl = globalThis.fetch, lookupFn } = options;
  const app = express();

  app.disable('x-powered-by');

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'public-web-asset-inspector',
      version: '1.0.0',
      policy: 'public-content-only',
    });
  });

  app.post('/api/extract', express.json({ limit: '64kb' }), async (req, res, next) => {
    try {
      const { url } = req.body || {};
      const t0 = performance.now();
      const { response, finalUrl } = await safeFetchPublic(url, {
        timeoutMs: 15000,
        accept:
          'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8',
        fetchImpl,
        lookupFn,
      });

      const contentType = (
        response.headers.get('content-type') || 'application/octet-stream'
      ).toLowerCase();
      const mime = contentType.split(';')[0].trim();

      if (mime === 'text/html' || mime === 'application/xhtml+xml') {
        const bytes = await readLimitedBytes(response, MAX_HTML_BYTES);
        const fetchMs = Math.round((performance.now() - t0) * 100) / 100;
        const html = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const challenge = detectAntiBotChallenge(response, html);
        if (challenge?.detected) {
          throw new PublicAccessError(
            `Target site returned a ${challenge.provider} (HTTP ${response.status}) instead of page content. This inspector only parses directly accessible public pages and does not bypass anti-bot or CAPTCHA gates.`,
            403,
            'CHALLENGE_GATED'
          );
        }
        const report = extractPublicAssets(html, finalUrl, {
          status: response.status,
          contentType: mime,
          byteLength: bytes.byteLength,
          fetchMs,
        });
        await enrichReportWithExternalCss(report, { fetchImpl, lookupFn });
        return res.json(report);
      }

      if (
        mime === 'application/json' ||
        mime.startsWith('text/') ||
        mime.endsWith('+xml') ||
        mime === 'application/xml'
      ) {
        const bytes = await readLimitedBytes(response, MAX_TEXT_PREVIEW_BYTES);
        const fetchMs = Math.round((performance.now() - t0) * 100) / 100;
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const report = buildDirectAssetReport(finalUrl, {
          status: response.status,
          contentType: mime,
          byteLength: bytes.byteLength,
          fetchMs,
        });
        report.directPreview = text.slice(0, 65536);
        return res.json(report);
      }

      // Binary media/document: avoid buffering full payload during extraction
      const declaredLen = Number(response.headers.get('content-length')) || 0;
      await response.body?.cancel().catch(() => {});
      const fetchMs = Math.round((performance.now() - t0) * 100) / 100;
      const report = buildDirectAssetReport(finalUrl, {
        status: response.status,
        contentType: mime,
        byteLength: declaredLen,
        fetchMs,
      });
      return res.json(report);
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/probe', express.json({ limit: '64kb' }), async (req, res, next) => {
    try {
      const urls = Array.isArray(req.body?.urls) ? req.body.urls.slice(0, 40) : [];
      if (urls.length === 0) {
        return res.json({ results: {} });
      }
      const entries = await Promise.all(
        urls.map((u) =>
          probePublicAssetMetadata(String(u), {
            timeoutMs: 5000,
            fetchImpl,
            lookupFn,
          })
        )
      );
      const results = {};
      for (const item of entries) {
        results[item.url] = item;
      }
      return res.json({ results });
    } catch (err) {
      return next(err);
    }
  });

  app.post(
    '/api/inspect-manifest',
    express.json({ limit: '64kb' }),
    async (req, res, next) => {
      try {
        const { url } = req.body || {};
        const { response, finalUrl } = await safeFetchPublic(url, {
          timeoutMs: 10000,
          accept:
            'application/vnd.apple.mpegurl,application/x-mpegurl,application/dash+xml,text/plain,*/*;q=0.8',
          fetchImpl,
          lookupFn,
        });
        const bytes = await readLimitedBytes(response, 2 * 1024 * 1024);
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const parsed = parseStreamManifest(text, finalUrl);
        return res.json({ url: finalUrl, byteLength: bytes.byteLength, ...parsed });
      } catch (err) {
        return next(err);
      }
    }
  );

  app.post(
    '/api/extract-html',
    express.json({ limit: '16mb' }),
    (req, res, next) => {
      try {
        const { html, baseUrl } = req.body || {};
        if (typeof html !== 'string' || !html.trim()) {
          throw new PublicAccessError(
            'Please paste or upload non-empty HTML source.',
            400,
            'EMPTY_HTML'
          );
        }
        if (Buffer.byteLength(html, 'utf8') > MAX_IMPORT_HTML_BYTES) {
          throw new PublicAccessError(
            'HTML source exceeds the 15 MB safety limit.',
            413,
            'PAYLOAD_TOO_LARGE'
          );
        }

        const resolvedBase =
          typeof baseUrl === 'string' && baseUrl.trim()
            ? validatePublicHttpUrl(baseUrl.trim()).toString()
            : 'https://example.com/';

        const report = extractPublicAssets(html, resolvedBase, {
          status: 200,
          contentType: 'text/html',
          byteLength: Buffer.byteLength(html, 'utf8'),
          fetchMs: 0,
        });
        report.mode = 'imported-html';
        return res.json(report);
      } catch (err) {
        return next(err);
      }
    }
  );

  app.get('/api/preview', async (req, res, next) => {
    try {
      const targetUrl = typeof req.query.url === 'string' ? req.query.url : '';
      const rangeHeader = req.headers.range;
      const validRange =
        typeof rangeHeader === 'string' && /^bytes=\d+-\d*$/.test(rangeHeader)
          ? rangeHeader
          : null;

      const { response, finalUrl } = await safeFetchPublic(targetUrl, {
        timeoutMs: 20000,
        extraHeaders: validRange ? { Range: validRange } : {},
        fetchImpl,
        lookupFn,
      });

      const contentType = resolveSafePreviewMime(
        response.headers.get('content-type'),
        finalUrl
      );

      // Unencrypted HLS (.m3u8) playlist proxy (blocks DRM/encrypted playlists)
      if (HLS_MIMES.has(contentType) || getUrlExtension(finalUrl) === 'm3u8') {
        const bytes = await readLimitedBytes(response, 2 * 1024 * 1024);
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const parsed = parseStreamManifest(text, finalUrl);
        if (parsed.encrypted) {
          throw new PublicAccessError(
            parsed.drmNotice ||
              'Encrypted / DRM-protected HLS stream cannot be unpacked or played.',
            403,
            'DRM_PROTECTED'
          );
        }
        const rewritten = rewriteHlsPlaylistForPreview(text, finalUrl);
        res.status(200);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, max-age=120');
        return res.send(rewritten);
      }

      const isSafePreview =
        SAFE_INLINE_IMAGE_MIMES.has(contentType) ||
        contentType.startsWith('video/') ||
        contentType.startsWith('audio/');

      if (!isSafePreview) {
        await response.body?.cancel().catch(() => {});
        throw new PublicAccessError(
          `Inline preview is restricted to safe raster image, audio, and video MIME types (received "${contentType}"). Use download instead.`,
          415,
          'UNSUPPORTED_PREVIEW_TYPE'
        );
      }

      res.status(response.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      const contentLength = response.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = response.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = response.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

      await streamWithLimit(response, res, MAX_PREVIEW_MEDIA_BYTES);
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/download', async (req, res, next) => {
    try {
      const targetUrl = typeof req.query.url === 'string' ? req.query.url : '';
      const requestedName =
        typeof req.query.filename === 'string' ? req.query.filename : undefined;

      const { response, finalUrl } = await safeFetchPublic(targetUrl, {
        timeoutMs: 30000,
        fetchImpl,
        lookupFn,
      });

      const contentType =
        response.headers.get('content-type') || 'application/octet-stream';
      const filename = sanitizeDownloadFilename(requestedName, finalUrl);

      res.setHeader('Content-Type', contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

      const contentLength = response.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);

      await streamWithLimit(response, res, MAX_DOWNLOAD_BYTES);
    } catch (err) {
      return next(err);
    }
  });

  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof PublicAccessError) {
      return res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          statusCode: err.statusCode,
        },
      });
    }

    console.error('[server error]', err);
    return res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Unexpected server error while inspecting the target URL.',
        statusCode: 500,
      },
    });
  });

  return app;
}
