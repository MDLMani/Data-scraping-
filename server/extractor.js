import * as cheerio from 'cheerio';
import { validatePublicHttpUrl } from './urlSafety.js';

const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'svg',
  'ico',
  'bmp',
  'tiff',
  'tif',
]);

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'ogv', 'mov', 'm4v']);
const STREAM_MANIFEST_EXTENSIONS = new Set(['m3u8', 'mpd']);
const FONT_EXTENSIONS = new Set(['woff', 'woff2', 'ttf', 'otf', 'eot']);

const IMG_DATA_ATTRS = [
  'src',
  'data-src',
  'data-original',
  'data-lazy-src',
  'data-lazy',
  'data-url',
  'data-img',
  'data-image',
  'data-hi-res-src',
  'data-full-src',
  'data-zoom-image',
  'data-large_image',
  'data-fallback-src',
  'data-src-webp',
  'data-src-avif',
];

/**
 * Parse a safe inline data:image/... URI (ignoring tiny 1x1 spacer pixels).
 * @param {string | undefined | null} raw
 * @param {number} idx
 */
function parseImageDataUri(raw, idx) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('data:image/') || trimmed.length < 64 || trimmed.length > 500_000) {
    return null;
  }
  const match = trimmed.match(/^data:(image\/[a-z0-9.+-]+)(?:;[a-z0-9=_-]+)*(?:;base64)?,/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  let ext = mime.split('/').pop() || 'png';
  if (ext === 'svg+xml') ext = 'svg';
  else if (ext === 'jpeg') ext = 'jpg';
  else if (ext === 'x-icon' || ext === 'vnd.microsoft.icon') ext = 'ico';
  return {
    url: trimmed,
    mimeType: mime,
    extension: ext,
    filename: `inline-image-${idx}.${ext}`,
    isDataUri: true,
  };
}
const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'wav',
  'ogg',
  'oga',
  'm4a',
  'flac',
  'aac',
  'opus',
]);
const DATA_DOC_EXTENSIONS = new Set([
  'pdf',
  'json',
  'csv',
  'tsv',
  'xml',
  'txt',
  'md',
  'yaml',
  'yml',
  'zip',
  'tar',
  'gz',
  '7z',
  'rar',
  'rss',
  'atom',
  'aep',
  'eps',
  'psd',
  'ai',
  'fig',
  'sketch',
  'xd',
  'cdr',
  'lottie',
  'tgs',
  'blend',
  'glb',
  'gltf',
  'obj',
  'fbx',
  'stl',
  'docx',
  'xlsx',
  'pptx',
  'rtf',
  'woff2',
  'woff',
  'ttf',
  'otf',
]);

const SOURCE_TIER_FORMATS = new Set([
  'AEP',
  'JSON',
  'SVG',
  'EPS',
  'PSD',
  'AI',
  'FIG',
  'SKETCH',
  'XD',
  'CDR',
  'LOTTIE',
  'TGS',
  'BLEND',
  'GLB',
  'GLTF',
  'OBJ',
  'FBX',
  'STL',
  'PDF',
  'CSV',
  'TSV',
  'XML',
  'TXT',
  'MD',
  'YAML',
  'YML',
  'ZIP',
  'TAR',
  'GZ',
  '7Z',
  'RAR',
  'DOCX',
  'XLSX',
  'PPTX',
  'CSS',
  'JS',
]);

function buildFormatCatalog({
  images = [],
  videos = [],
  audio = [],
  documents = [],
  fonts = [],
  icons = [],
  inlineSvgs = [],
  sourceAssets = [],
}) {
  const byFormat = new Map();
  const addEntry = (fmt, url, filename) => {
    const key = (fmt || '').toUpperCase();
    if (!key) return;
    if (!byFormat.has(key)) {
      byFormat.set(key, {
        format: key,
        tier: SOURCE_TIER_FORMATS.has(key) ? 'source' : 'media',
        count: 0,
        items: [],
      });
    }
    const bucket = byFormat.get(key);
    if (url && bucket.items.some((x) => x.url === url)) return;
    bucket.count += 1;
    if (url) {
      bucket.items.push({ url, filename: filename || deriveFilename(url, key.toLowerCase()) });
    }
  };

  for (const group of [...images, ...videos, ...audio, ...documents, ...fonts, ...icons]) {
    const variants = group.variants?.length ? group.variants : [group];
    for (const v of variants) {
      const ext = v.extension || v.mimeType?.split('/').pop() || '';
      addEntry(ext, v.url, v.filename);
    }
  }
  for (const src of sourceAssets) {
    addEntry(src.extension || (src.mimeType === 'text/css' ? 'CSS' : 'JS'), src.url, src.filename);
  }
  if (inlineSvgs.length > 0) {
    for (const svg of inlineSvgs) {
      if (!byFormat.has('SVG')) {
        byFormat.set('SVG', { format: 'SVG', tier: 'source', count: 0, items: [] });
      }
      const bucket = byFormat.get('SVG');
      bucket.count += 1;
      bucket.items.push({ inlineSvgId: svg.id, filename: svg.filename, markup: svg.markup });
    }
  }

  return Array.from(byFormat.values()).sort((a, b) => {
    if (a.tier !== b.tier) return a.tier === 'source' ? -1 : 1;
    return b.count - a.count;
  });
}

/**
 * Extract lowercase file extension from a URL pathname.
 * @param {string} urlStr
 * @returns {string}
 */
export function getUrlExtension(urlStr) {
  try {
    const pathname = new URL(urlStr).pathname;
    const lastSegment = pathname.split('/').pop() || '';
    const dotIdx = lastSegment.lastIndexOf('.');
    if (dotIdx <= 0 || dotIdx === lastSegment.length - 1) return '';
    return lastSegment.slice(dotIdx + 1).toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Derive a clean filename from a URL or fallback prefix.
 * @param {string} urlStr
 * @param {string} fallback
 * @returns {string}
 */
export function deriveFilename(urlStr, fallback = 'asset') {
  try {
    const u = new URL(urlStr);
    const raw = u.pathname.split('/').filter(Boolean).pop();
    if (raw) {
      return (
        decodeURIComponent(raw)
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(0, 120) || fallback
      );
    }
    return `${u.hostname.replace(/[^a-zA-Z0-9.-]/g, '_')}_${fallback}`;
  } catch {
    return fallback;
  }
}

/**
 * Format seconds into MM:SS or HH:MM:SS.
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatDurationSeconds(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '';
  const rounded = Math.round(totalSeconds);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Parse ISO 8601 duration strings like "PT2M35S" or "PT1H04M12S".
 * @param {string | undefined} iso
 * @returns {{ seconds: number | null, formatted: string }}
 */
export function parseIsoDuration(iso) {
  if (!iso || typeof iso !== 'string') return { seconds: null, formatted: '' };
  const match = iso
    .trim()
    .match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!match) return { seconds: null, formatted: '' };
  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const minutes = Number(match[3] || 0);
  const seconds = Number(match[4] || 0);
  const total = days * 86400 + hours * 3600 + minutes * 60 + seconds;
  if (!total) return { seconds: null, formatted: '' };
  return { seconds: total, formatted: formatDurationSeconds(total) };
}

/**
 * Infer a human-readable quality badge from dimensions, descriptors, or URL tokens.
 * @param {object} opts
 * @returns {string}
 */
export function inferQualityTag({ width, height, url = '', descriptor = '' } = {}) {
  const combined = `${descriptor} ${url}`.toLowerCase();
  if (/(?:^|[^a-z0-9])(2160p|4k|uhd)(?:$|[^a-z0-9])/.test(combined)) return '4K UHD';
  if (/(?:^|[^a-z0-9])1440p(?:$|[^a-z0-9])/.test(combined)) return '1440p QHD';
  if (/(?:^|[^a-z0-9])1080p(?:$|[^a-z0-9])/.test(combined)) return '1080p FHD';
  if (/(?:^|[^a-z0-9])720p(?:$|[^a-z0-9])/.test(combined)) return '720p HD';
  if (/(?:^|[^a-z0-9])480p(?:$|[^a-z0-9])/.test(combined)) return '480p SD';
  if (/(?:^|[^a-z0-9])360p(?:$|[^a-z0-9])/.test(combined)) return '360p';

  const w = Number(width);
  const h = Number(height);
  if (Number.isFinite(h) && h > 0) {
    if (h >= 2160 || w >= 3840) return '4K UHD';
    if (h >= 1440 || w >= 2560) return '1440p QHD';
    if (h >= 1080 || w >= 1920) return '1080p FHD';
    if (h >= 720 || w >= 1280) return '720p HD';
    if (h >= 480) return '480p SD';
    return `${w || '?'}×${h}`;
  }

  const pxMatch = url.match(/\/(\d{2,4})px-/i);
  if (pxMatch) return `${pxMatch[1]}px`;
  if (descriptor) return descriptor;
  return '';
}

const NON_ID_QUERY_PARAMS = new Set([
  'w',
  'width',
  'h',
  'height',
  'q',
  'quality',
  'fit',
  'auto',
  'format',
  'fm',
  'dpr',
  's',
  'size',
  'resize',
  'crop',
  't',
  'ts',
  '_',
  'cb',
  'cache',
  'fbclid',
  'gclid',
]);

/**
 * Compute a canonical grouping key for an asset URL so format/resolution variants
 * (e.g., 250px vs 500px, .svg vs .png, _720p.mp4 vs _1080p.mp4 vs .ogv) merge cleanly
 * into one card while preserving distinct items that differ by identifying query params (?id=1 vs ?id=2).
 * @param {string} urlStr
 * @param {string} category
 * @returns {string}
 */
export function getCanonicalAssetKey(urlStr, category = 'asset') {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();

    // Unwrap Next.js image optimizer URLs (/ _next/image?url=...&w=640)
    if (u.pathname.endsWith('/_next/image') && u.searchParams.get('url')) {
      const inner = u.searchParams.get('url');
      const unwrapped = new URL(inner, u.origin).toString();
      return getCanonicalAssetKey(unwrapped, category);
    }

    const parts = u.pathname.split('/').filter(Boolean);
    let last = parts.pop() || '';
    try {
      last = decodeURIComponent(last);
    } catch {
      // Keep raw segment if malformed percent-encoding
    }

    // Handle Wikimedia /thumb/a/ab/Name.svg/250px-Name.svg.png -> /a/ab/Name.svg
    const thumbIdx = parts.findIndex((p) => p.toLowerCase() === 'thumb');
    if (thumbIdx !== -1 && parts.length > thumbIdx + 1) {
      last = parts.pop();
      try {
        last = decodeURIComponent(last);
      } catch {
        // Keep raw segment
      }
      parts.splice(thumbIdx, 1);
    }

    // For images, strip pure resolution/size directory segments (/300x200/, /w_400/, /small/)
    const cleanParts =
      category === 'image'
        ? parts.filter(
            (p) =>
              !/^(?:\d{2,4}x\d{2,4}|[wh]_\d{2,4}|px\d{2,4}|thumb|thumbs|small|medium|large)$/i.test(
                p
              )
          )
        : parts;

    // Strip IMDb-style dynamic resize suffix (._V1_UX300_.jpg)
    let stem = last.replace(/\._V\d+_.*$/i, '');
    // Strip stacked media/design/doc extensions
    stem = stem.replace(
      /(?:\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|mp4|webm|ogv|mov|m4v|m3u8|mpd|mp3|wav|ogg|oga|m4a|flac|aac|opus|aep|eps|psd|ai|fig|sketch|xd|cdr|lottie|tgs|blend|glb|gltf|obj|fbx|stl|pdf|json|csv|xml|zip))+$/i,
      ''
    );
    // Strip thumbnail width prefix (250px-, 960px-) and resolution/density suffixes
    stem = stem
      .replace(/^\d+px-/i, '')
      .replace(/[-_@](?:\d{3,4}p|\d{2,4}x\d{2,4}|\d+x|\d+w|4k|uhd|fhd|hd|sd|thumb|small|medium|large)$/i, '')
      .toLowerCase();

    // Preserve identifying query parameters so /video?id=1 and /video?id=2 never collapse
    const idParams = [];
    for (const [k, v] of u.searchParams.entries()) {
      const kl = k.toLowerCase();
      if (NON_ID_QUERY_PARAMS.has(kl) || kl.startsWith('utm_')) continue;
      idParams.push(`${kl}=${v}`);
    }
    idParams.sort();
    const qSuffix = idParams.length > 0 ? `?${idParams.join('&')}` : '';

    const dir = cleanParts.join('/').toLowerCase();
    return `${category}:${host}/${dir}/${stem || last.toLowerCase()}${qSuffix}`;
  } catch {
    return `${category}:${urlStr}`;
  }
}

/**
 * Score a variant so the highest-quality / vector / non-manifest option is selected first.
 * @param {object} v
 * @param {string} category
 * @returns {number}
 */
function scoreVariant(v, category) {
  let score = 0;
  const ext = (v.extension || '').toLowerCase();
  const q = `${v.quality || ''} ${v.descriptor || ''} ${v.url || ''}`.toLowerCase();

  if (category === 'image') {
    if (ext === 'svg') score += 5000000;
    if (ext === 'png' || ext === 'webp' || ext === 'avif') score += 50;
    const pxMatch = v.url?.match(/\/(\d{2,4})px-/i);
    if (pxMatch) score += Number(pxMatch[1]) * 10;
    if (v.width && v.height) score += Number(v.width) * Number(v.height);
    if (/\b3x\b/.test(q)) score += 3000;
    if (/\b2x\b/.test(q)) score += 2000;
  } else if (category === 'video') {
    if (!v.isStreamManifest) score += 100000;
    if (ext === 'mp4') score += 500;
    else if (ext === 'webm') score += 400;
    if (/(?:^|[^a-z0-9])(2160p|4k|uhd)(?:$|[^a-z0-9])/.test(q)) score += 21600;
    else if (/(?:^|[^a-z0-9])1440p(?:$|[^a-z0-9])/.test(q)) score += 14400;
    else if (/(?:^|[^a-z0-9])1080p(?:$|[^a-z0-9])/.test(q)) score += 10800;
    else if (/(?:^|[^a-z0-9])720p(?:$|[^a-z0-9])/.test(q)) score += 7200;
    else if (/(?:^|[^a-z0-9])480p(?:$|[^a-z0-9])/.test(q)) score += 4800;
    else if (/(?:^|[^a-z0-9])360p(?:$|[^a-z0-9])/.test(q)) score += 3600;
    if (v.width && v.height) score += Number(v.width) + Number(v.height);
  } else if (category === 'audio') {
    if (ext === 'flac' || ext === 'wav') score += 500;
    else if (ext === 'mp3' || ext === 'm4a') score += 400;
  }
  return score;
}

/**
 * Format a clear dropdown label for a format/quality variant.
 * @param {object} v
 * @returns {string}
 */
function buildVariantOptionLabel(v) {
  const fmt = (v.extension || v.mimeType?.split('/').pop() || 'FILE').toUpperCase();
  const parts = [fmt];
  if (v.extension === 'svg') {
    parts.push('Vector');
  } else if (v.quality) {
    parts.push(v.quality);
  } else if (v.width && v.height) {
    parts.push(`${v.width}×${v.height}`);
  } else if (v.descriptor) {
    parts.push(v.descriptor);
  }
  if (v.isStreamManifest) parts.push('Manifest');
  return parts.join(' • ');
}

/**
 * Group deduplicated URLs by canonical asset identity so format/quality variants
 * appear inside a single card's dropdown rather than duplicating cards.
 * @param {Array<object>} items
 * @param {string} category
 * @returns {Array<object>}
 */
export function groupAssetVariants(items, category) {
  const groups = new Map();

  for (const item of items) {
    const key = getCanonicalAssetKey(item.url, category);
    const variant = {
      id: item.id,
      url: item.url,
      filename: item.filename,
      extension: item.extension,
      mimeType: item.mimeType,
      width: item.width,
      height: item.height,
      duration: item.duration,
      quality: item.quality,
      descriptor: item.descriptor || '',
      declaredSize: item.declaredSize,
      publishedAt: item.publishedAt,
      poster: item.poster,
      isStreamManifest: item.isStreamManifest,
      note: item.note,
      sources: item.sources,
      optionLabel: buildVariantOptionLabel(item),
    };

    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, {
        ...item,
        variants: [variant],
      });
    } else {
      existing.variants.push(variant);
      if (!existing.label && item.label) existing.label = item.label;
      if (!existing.poster && item.poster) existing.poster = item.poster;
      if (!existing.duration && item.duration) existing.duration = item.duration;
      for (const s of item.sources || []) {
        if (!existing.sources.includes(s)) existing.sources.push(s);
      }
    }
  }

  return Array.from(groups.values()).map((group, idx) => {
    group.variants.sort((a, b) => scoreVariant(b, category) - scoreVariant(a, category));
    const primary = group.variants[0];
    const availableFormats = Array.from(
      new Set(group.variants.map((v) => (v.extension || '').toUpperCase()).filter(Boolean))
    );
    const availableQualities = Array.from(
      new Set(group.variants.map((v) => v.quality).filter(Boolean))
    );

    return {
      ...group,
      id: `${category}-${idx + 1}`,
      url: primary.url,
      filename: primary.filename,
      extension: primary.extension,
      mimeType: primary.mimeType || group.mimeType,
      width: primary.width || group.width,
      height: primary.height || group.height,
      quality: primary.quality || group.quality,
      isStreamManifest: primary.isStreamManifest,
      note: primary.note,
      variantCount: group.variants.length,
      availableFormats,
      availableQualities,
    };
  });
}

/**
 * Resolve a raw href/src against a base URL and verify it is a public HTTP/HTTPS URL.
 * Returns null for data:, javascript:, mailto:, or private/invalid targets.
 * @param {string | undefined | null} raw
 * @param {string} baseUrl
 * @returns {string | null}
 */
export function resolvePublicUrl(raw, baseUrl) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:')
  ) {
    return null;
  }

  try {
    const resolved = new URL(trimmed, baseUrl);
    resolved.hash = '';
    const validated = validatePublicHttpUrl(resolved.toString());
    return validated.toString();
  } catch {
    return null;
  }
}

/**
 * Parse an HTML srcset attribute into individual candidate URLs + descriptors.
 * @param {string | undefined} srcset
 * @returns {Array<{url: string, descriptor: string}>}
 */
export function parseSrcset(srcset) {
  if (!srcset || typeof srcset !== 'string') return [];
  const entries = [];
  for (const part of srcset.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const pieces = trimmed.split(/\s+/);
    const url = pieces[0];
    const descriptor = pieces.slice(1).join(' ');
    if (url) entries.push({ url, descriptor });
  }
  return entries;
}

/**
 * Safely coerce any extracted value (including nested JSON-LD text objects) into a clean string.
 * Never returns an Object or Array so React rendering never crashes.
 * @param {unknown} val
 * @returns {string}
 */
function asSafeText(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) {
    for (const item of val) {
      const s = asSafeText(item);
      if (s) return s;
    }
    return '';
  }
  if (typeof val === 'object') {
    for (const key of ['plainText', 'text', 'value', 'name', 'title', '@value']) {
      if (typeof val[key] === 'string' && val[key].trim()) {
        return val[key].trim();
      }
    }
  }
  return '';
}

/**
 * Safely coerce a width/height value into a finite positive number or null.
 * @param {unknown} val
 * @returns {number | null}
 */
function asSafeNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'object') {
    return asSafeNumber(val.value);
  }
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * Add an item to a deduplicated map keyed by normalized URL.
 * @param {Map<string, object>} map
 * @param {string | null} url
 * @param {object} meta
 */
function addUniqueAsset(map, url, meta) {
  if (!url) return;
  const safeLabel = asSafeText(meta.label);
  const safeMime = asSafeText(meta.mimeType);
  const safeWidth = asSafeNumber(meta.width);
  const safeHeight = asSafeNumber(meta.height);
  const safeDuration = asSafeText(meta.duration);
  const safeDeclaredSize = asSafeText(meta.declaredSize);
  const safePublishedAt = asSafeText(meta.publishedAt);
  const safeDescriptor = asSafeText(meta.descriptor);
  const safeQuality = asSafeText(meta.quality);

  const existing = map.get(url);
  const isGenericLabel = (lbl) =>
    !lbl ||
    /^(?:\d+x|\d+w|video poster|json-ld thumbnail|og:image|twitter:image)$/i.test(
      lbl.trim()
    );
  if (existing) {
    if (safeLabel && (isGenericLabel(existing.label) || !existing.label)) {
      existing.label = safeLabel;
    }
    if (!existing.mimeType && safeMime) existing.mimeType = safeMime;
    if (!existing.poster && meta.poster) existing.poster = meta.poster;
    if (!existing.width && safeWidth) existing.width = safeWidth;
    if (!existing.height && safeHeight) existing.height = safeHeight;
    if (!existing.duration && safeDuration) existing.duration = safeDuration;
    if (!existing.quality && safeQuality) existing.quality = safeQuality;
    if (!existing.declaredSize && safeDeclaredSize) existing.declaredSize = safeDeclaredSize;
    if (!existing.publishedAt && safePublishedAt) existing.publishedAt = safePublishedAt;
    if (meta.source && !existing.sources.includes(meta.source)) {
      existing.sources.push(meta.source);
    }
    return;
  }

  const quality =
    safeQuality ||
    inferQualityTag({
      width: safeWidth,
      height: safeHeight,
      url,
      descriptor: safeDescriptor,
    });

  map.set(url, {
    id: `${meta.category || 'asset'}-${map.size + 1}`,
    url,
    filename: meta.filename || deriveFilename(url, meta.category || 'asset'),
    extension: meta.extension || getUrlExtension(url),
    isDataUri: Boolean(meta.isDataUri),
    label: safeLabel,
    mimeType: safeMime,
    width: safeWidth,
    height: safeHeight,
    duration: safeDuration,
    quality,
    descriptor: safeDescriptor,
    declaredSize: safeDeclaredSize,
    publishedAt: safePublishedAt,
    poster: typeof meta.poster === 'string' ? meta.poster : null,
    isStreamManifest: Boolean(meta.isStreamManifest),
    note: asSafeText(meta.note),
    sources: meta.source ? [meta.source] : [],
  });
}

/**
 * Extract structured HTML tables from the document.
 * @param {import('cheerio').CheerioAPI} $
 * @returns {Array<object>}
 */
function extractTables($) {
  const tables = [];
  $('table').each((idx, tableEl) => {
    if (tables.length >= 100) return false;
    const $table = $(tableEl);
    const caption = $table.find('caption').first().text().replace(/\s+/g, ' ').trim();

    const headers = [];
    $table
      .find('thead tr')
      .first()
      .find('th, td')
      .each((_, cell) => {
        headers.push($(cell).text().replace(/\s+/g, ' ').trim());
      });

    const rows = [];
    const bodyRows = $table.find('tbody tr').length
      ? $table.find('tbody tr')
      : $table.find('tr');

    bodyRows.each((rowIdx, trEl) => {
      if (rows.length >= 500) return false;
      const $tr = $(trEl);
      if (rowIdx === 0 && headers.length === 0 && $tr.find('th').length > 0) {
        $tr.find('th, td').each((_, cell) => {
          headers.push($(cell).text().replace(/\s+/g, ' ').trim());
        });
        return;
      }
      const cells = [];
      $tr.find('td, th').each((_, cell) => {
        cells.push($(cell).text().replace(/\s+/g, ' ').trim());
      });
      if (cells.some((c) => c.length > 0)) {
        rows.push(cells);
      }
    });

    if (headers.length > 0 || rows.length > 0) {
      tables.push({
        id: `table-${idx + 1}`,
        caption: caption || `Table ${idx + 1}`,
        headers,
        rows,
        rowCount: rows.length,
      });
    }
  });
  return tables;
}

/**
 * Walk parsed JSON-LD objects to extract embedded VideoObject / AudioObject / ImageObject items.
 * @param {unknown} node
 * @param {string} baseUrl
 * @param {object} maps
 */
function extractJsonLdMedia(node, baseUrl, maps, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 45) return;
  if (Array.isArray(node)) {
    for (const entry of node) extractJsonLdMedia(entry, baseUrl, maps, depth + 1);
    return;
  }

  const rawType = asSafeText(node['@type']).toLowerCase();
  const contentUrl = resolvePublicUrl(
    asSafeText(
      node.contentUrl || node.url || node.embedUrl || node.file || node.src || node.stream
    ),
    baseUrl
  );
  const thumbUrl = resolvePublicUrl(
    typeof node.thumbnailUrl === 'string'
      ? node.thumbnailUrl
      : asSafeText(node.thumbnailUrl?.url),
    baseUrl
  );
  const { formatted: isoDuration } = parseIsoDuration(
    typeof node.duration === 'string' ? node.duration : ''
  );
  const numDur =
    typeof node.duration === 'number' && node.duration > 0 && node.duration < 86400
      ? node.duration
      : null;
  const runtimeSec = numDur ?? asSafeNumber(node.runtime?.value ?? node.runtime);
  const duration = isoDuration || (runtimeSec ? formatDurationSeconds(runtimeSec) : '');
  const width = asSafeNumber(node.width);
  const height = asSafeNumber(node.height);
  const declaredSize = asSafeText(node.contentSize);
  const publishedAt = asSafeText(node.uploadDate || node.datePublished);
  const label = asSafeText(
    node.name || node.title || node.caption || node.description || node.displayName
  );
  const mimeType = asSafeText(
    node.encodingFormat ||
      node.videoMimeType ||
      node.audioMimeType ||
      node.mimeType ||
      node.type
  );
  const qualityHint = asSafeText(
    node.displayName ||
      node.quality ||
      node.videoQuality ||
      node.definition ||
      node.res ||
      node.label
  );

  if (thumbUrl) {
    addUniqueAsset(maps.imageMap, thumbUrl, {
      category: 'image',
      label: label ? `${label} (thumbnail)` : 'JSON-LD thumbnail',
      source: 'json-ld[thumbnailUrl]',
    });
  }

  for (const imgKey of [
    'image',
    'thumbnail',
    'poster',
    'cover',
    'banner',
    'avatar',
    'icon',
    'logo',
    'photo',
    'previewImage',
    'artwork',
    'merchStill300',
    'boxshot300',
    'billboardOrStoryArt960',
    'billboardOrStoryArt1280',
    'eclipseBillboardRedux1280',
    'eclipseBillboardRedux1920',
    'brandLogoCropped48h',
    'logoStackCropped350',
    'webpUrl',
    'svgUrl',
    'pngUrl',
    'jpgUrl',
  ]) {
    const val = node[imgKey];
    if (typeof val === 'string') {
      const resolved = resolvePublicUrl(val, baseUrl);
      if (resolved) {
        addUniqueAsset(maps.imageMap, resolved, {
          category: 'image',
          label: label || imgKey,
          source: `json[${imgKey}]`,
        });
      }
    } else if (val && typeof val === 'object' && typeof val.url === 'string') {
      const resolved = resolvePublicUrl(val.url, baseUrl);
      if (resolved) {
        addUniqueAsset(maps.imageMap, resolved, {
          category: 'image',
          label: label || imgKey,
          width: asSafeNumber(val.width),
          height: asSafeNumber(val.height),
          source: `json[${imgKey}]`,
        });
      }
    }
  }

  for (const arrKey of ['images', 'thumbnails', 'photos']) {
    if (Array.isArray(node[arrKey])) {
      for (const entry of node[arrKey]) {
        if (typeof entry === 'string') {
          const resolved = resolvePublicUrl(entry, baseUrl);
          if (resolved) {
            addUniqueAsset(maps.imageMap, resolved, {
              category: 'image',
              label: label || arrKey,
              source: `json[${arrKey}]`,
            });
          }
        }
      }
    }
  }

  for (const vidKey of [
    'videoUrl',
    'video_url',
    'videoSrc',
    'trailerUrl',
    'trailer_url',
    'previewVideo',
    'hdUrl',
    'hd_url',
    'sdUrl',
    'sd_url',
    'lowUrl',
    'highUrl',
    'mp4Url',
    'mp4',
    'webmUrl',
    'webm',
    'streamUrl',
    'hlsUrl',
    'hls',
    'dashUrl',
  ]) {
    if (typeof node[vidKey] === 'string') {
      const resolved = resolvePublicUrl(node[vidKey], baseUrl);
      if (resolved) {
        const ext = getUrlExtension(resolved);
        const keyLower = vidKey.toLowerCase();
        const inferredQuality =
          qualityHint ||
          (keyLower.startsWith('hd') || keyLower === 'highurl'
            ? 'HD'
            : keyLower.startsWith('sd') || keyLower === 'lowurl'
              ? 'SD'
              : '');
        addUniqueAsset(maps.videoMap, resolved, {
          category: 'video',
          label: label || vidKey,
          duration,
          quality: inferredQuality,
          isStreamManifest:
            STREAM_MANIFEST_EXTENSIONS.has(ext) || keyLower.includes('hls'),
          source: `json[${vidKey}]`,
        });
      }
    }
  }

  for (const audKey of ['audioUrl', 'mp3Url']) {
    if (typeof node[audKey] === 'string') {
      const resolved = resolvePublicUrl(node[audKey], baseUrl);
      if (resolved) {
        addUniqueAsset(maps.audioMap, resolved, {
          category: 'audio',
          label: label || audKey,
          duration,
          source: `json[${audKey}]`,
        });
      }
    }
  }

  for (const dlKey of ['downloadUrl', 'fileUrl', 'mediaUrl', 'originalUrl']) {
    if (typeof node[dlKey] === 'string') {
      const resolved = resolvePublicUrl(node[dlKey], baseUrl);
      if (resolved) {
        const ext = getUrlExtension(resolved);
        if (IMAGE_EXTENSIONS.has(ext)) {
          addUniqueAsset(maps.imageMap, resolved, { category: 'image', label: label || dlKey, source: `json[${dlKey}]` });
        } else if (VIDEO_EXTENSIONS.has(ext) || STREAM_MANIFEST_EXTENSIONS.has(ext)) {
          addUniqueAsset(maps.videoMap, resolved, { category: 'video', label: label || dlKey, isStreamManifest: STREAM_MANIFEST_EXTENSIONS.has(ext), source: `json[${dlKey}]` });
        } else if (AUDIO_EXTENSIONS.has(ext)) {
          addUniqueAsset(maps.audioMap, resolved, { category: 'audio', label: label || dlKey, source: `json[${dlKey}]` });
        } else if (DATA_DOC_EXTENSIONS.has(ext)) {
          addUniqueAsset(maps.documentMap, resolved, { category: 'document', label: label || dlKey, source: `json[${dlKey}]` });
        }
      }
    }
  }

  if (contentUrl) {
    const ext = getUrlExtension(contentUrl);
    const mimeLower = mimeType.toLowerCase();
    const isVideoNode =
      rawType.includes('video') ||
      VIDEO_EXTENSIONS.has(ext) ||
      STREAM_MANIFEST_EXTENSIONS.has(ext) ||
      mimeLower.startsWith('video/') ||
      mimeLower === 'mp4' ||
      mimeLower === 'm3u8';
    const isAudioNode =
      !isVideoNode &&
      (rawType.includes('audio') ||
        AUDIO_EXTENSIONS.has(ext) ||
        mimeLower.startsWith('audio/'));

    if (isVideoNode) {
      addUniqueAsset(maps.videoMap, contentUrl, {
        category: 'video',
        label,
        mimeType,
        width,
        height,
        duration,
        quality: qualityHint,
        declaredSize,
        publishedAt,
        poster: thumbUrl,
        isStreamManifest:
          STREAM_MANIFEST_EXTENSIONS.has(ext) || mimeLower === 'm3u8',
        source: 'json-ld[VideoObject]',
      });
    } else if (isAudioNode) {
      addUniqueAsset(maps.audioMap, contentUrl, {
        category: 'audio',
        label,
        mimeType,
        duration,
        declaredSize,
        publishedAt,
        source: 'json-ld[AudioObject]',
      });
    } else if (rawType.includes('image') || IMAGE_EXTENSIONS.has(ext)) {
      addUniqueAsset(maps.imageMap, contentUrl, {
        category: 'image',
        label,
        mimeType,
        width,
        height,
        declaredSize,
        publishedAt,
        source: 'json-ld[ImageObject]',
      });
    }
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      extractJsonLdMedia(val, baseUrl, maps, depth + 1);
    }
  }
}

/**
 * Decode common JS string escape sequences in inline scripts while keeping JSON quotes/backslashes intact.
 * @param {string} raw
 * @returns {string}
 */
function decodeScriptEscapes(raw) {
  return raw
    .replace(/\\\//g, '/')
    .replace(/\\u00([0-9a-fA-F]{2})/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return code === 0x22 || code === 0x5c ? `\\u00${hex}` : String.fromCharCode(code);
    })
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return code === 0x22 || code === 0x5c ? `\\x${hex}` : String.fromCharCode(code);
    })
    .replace(/&amp;/g, '&');
}

/**
 * Extract and parse large JS state assignments (e.g. reactContext, __INITIAL_STATE__, __NEXT_DATA__, ytInitialData)
 * using string-aware balanced brace matching.
 * @param {string} normalizedScript
 * @returns {Array<{ id: string, data: unknown, byteLength: number }>}
 */
function parseJsAssignedJsonObjects(normalizedScript) {
  const results = [];
  if (!normalizedScript || normalizedScript.length > 3_000_000) return results;

  const assignRegex =
    /(?:(?:window|globalThis|self|netflix)\.[a-zA-Z0-9_$.]+|(?:__NEXT_DATA__|__INITIAL_STATE__|__NUXT__|ytInitialData|ytInitialPlayerResponse|reactContext)|(?:var|let|const)\s+([a-zA-Z0-9_$]{3,40}))\s*=\s*\{/g;

  let m;
  while ((m = assignRegex.exec(normalizedScript)) !== null && results.length < 8) {
    const startIdx = normalizedScript.indexOf('{', m.index);
    if (startIdx < 0) continue;

    let depth = 0;
    let inString = false;
    let escaped = false;
    let endIdx = -1;

    for (let i = startIdx; i < normalizedScript.length; i += 1) {
      const ch = normalizedScript[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        if (inString) escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }

    if (endIdx > startIdx) {
      const candidateJson = normalizedScript.slice(startIdx, endIdx + 1);
      if (candidateJson.length >= 40) {
        try {
          const parsed = JSON.parse(candidateJson);
          if (parsed && typeof parsed === 'object') {
            const labelMatch = normalizedScript.slice(m.index, startIdx).match(/([a-zA-Z0-9_$.]+)\s*=$/);
            results.push({
              id: labelMatch?.[1] || `js-state-${results.length + 1}`,
              data: parsed,
              byteLength: Buffer.byteLength(candidateJson, 'utf8'),
            });
          }
        } catch {
          // Ignore JS object literals that are not strict JSON
        }
      }
      assignRegex.lastIndex = endIdx + 1;
    }
  }
  return results;
}

/**
 * Walk hydrated state, JSON-LD, and DOM elements to capture structured Seasons/Episodes,
 * Audio/Subtitle tracks, Cast/Genres, and Related/Trending title cards.
 */
function extractStructuredCatalog({
  jsonLd = [],
  parsedStates = [],
  $,
  effectiveBase,
  imageMap,
  videoMap,
}) {
  const episodeMap = new Map();
  const relatedMap = new Map();
  const audioLangSet = new Set();
  const subtitleSet = new Set();
  const castSet = new Set();
  const creatorSet = new Set();
  const genreSet = new Set();
  const advisorySet = new Set();

  const buildTitleUrl = (videoId) => {
    if (!videoId) return '';
    try {
      const base = new URL(effectiveBase);
      const langPrefix = base.pathname.match(/^(\/[a-z]{2}(?:-[a-z]{2})?)\/title\//i)?.[1] || '';
      return new URL(`${langPrefix}/title/${videoId}`, base.origin).toString();
    } catch {
      return '';
    }
  };

  const upsertEpisode = ({
    seasonNumber = null,
    seasonTitle = '',
    episodeNumber = null,
    title = '',
    duration = '',
    runtimeSec = null,
    synopsis = '',
    posterUrl = null,
    streamUrl = null,
    videoId = null,
    source = 'state',
  }) => {
    const cleanTitle = asSafeText(title);
    if (!cleanTitle) return;
    const sNum = Number.isFinite(Number(seasonNumber)) && Number(seasonNumber) > 0
      ? Number(seasonNumber)
      : (() => {
        const m = String(seasonTitle || '').match(/(\d+)/);
        return m ? Number(m[1]) : null;
      })();
    const eNum = Number.isFinite(Number(episodeNumber)) && Number(episodeNumber) > 0
      ? Number(episodeNumber)
      : null;
    const normSeason = seasonTitle || (sNum ? `Season ${sNum}` : 'Episodes');
    const sec = Number.isFinite(Number(runtimeSec)) && Number(runtimeSec) > 0 ? Number(runtimeSec) : null;
    const fmtDur = duration || (sec ? formatDurationSeconds(sec) : '');
    const key = `${sNum || normSeason.toLowerCase()}::${eNum ?? ''}::${cleanTitle.toLowerCase()}`;

    const resolvedPoster = posterUrl ? resolvePublicUrl(posterUrl, effectiveBase) : null;
    const resolvedStream = streamUrl ? resolvePublicUrl(streamUrl, effectiveBase) : null;
    if (resolvedPoster) {
      addUniqueAsset(imageMap, resolvedPoster, {
        category: 'image',
        label: `${normSeason}${eNum ? ` E${eNum}` : ''}: ${cleanTitle}`,
        source: 'episode[still]',
      });
    }
    if (resolvedStream) {
      const ext = getUrlExtension(resolvedStream);
      addUniqueAsset(videoMap, resolvedStream, {
        category: 'video',
        label: `${normSeason}${eNum ? ` E${eNum}` : ''}: ${cleanTitle}`,
        duration: fmtDur,
        poster: resolvedPoster,
        isStreamManifest: STREAM_MANIFEST_EXTENSIONS.has(ext),
        source: 'episode[stream]',
      });
    }

    const existing = episodeMap.get(key);
    if (existing) {
      if (!existing.synopsis && synopsis) existing.synopsis = asSafeText(synopsis);
      if (!existing.posterUrl && resolvedPoster) existing.posterUrl = resolvedPoster;
      if (!existing.duration && fmtDur) existing.duration = fmtDur;
      if (!existing.runtimeSec && sec) existing.runtimeSec = sec;
      if (!existing.streamUrl && resolvedStream) {
        existing.streamUrl = resolvedStream;
        existing.isPublicStream = true;
        existing.availabilityNote = 'Public stream available';
      }
      return;
    }

    episodeMap.set(key, {
      id: `ep-${episodeMap.size + 1}`,
      seasonNumber: sNum,
      seasonTitle: normSeason,
      episodeNumber: eNum,
      title: cleanTitle,
      duration: fmtDur,
      runtimeSec: sec,
      synopsis: asSafeText(synopsis),
      posterUrl: resolvedPoster,
      streamUrl: resolvedStream,
      pageUrl: buildTitleUrl(videoId),
      isPublicStream: Boolean(resolvedStream),
      availabilityNote: resolvedStream
        ? 'Public stream available'
        : 'Subscription / DRM stream (no public video URL)',
      source,
    });
  };

  const pushNames = (arr, targetSet) => {
    if (!arr) return;
    const list = Array.isArray(arr) ? arr : Array.isArray(arr.edges) ? arr.edges.map((e) => e?.node || e) : [];
    for (const item of list) {
      const val = typeof item === 'string'
        ? item.trim()
        : asSafeText(item?.name || item?.title || item?.language || item?.label || item?.reason || item?.text);
      if (val && targetSet.size < 80) targetSet.add(val);
    }
  };

  const visitCatalog = (node, depth = 0, currentSeason = { number: null, title: '' }) => {
    if (!node || typeof node !== 'object' || depth > 45) return;
    if (Array.isArray(node)) {
      for (const item of node) visitCatalog(item, depth + 1, currentSeason);
      return;
    }

    const tn = asSafeText(node.__typename || node['@type']).toLowerCase();
    let activeSeason = currentSeason;

    if (tn === 'season' || tn === 'tvseason' || (Array.isArray(node.episodes?.edges) && (node.title || node.number || node.seasonNumber))) {
      const sTitle = asSafeText(node.title || node.longName || node.name);
      const sNum = asSafeNumber(node.number ?? node.seasonNumber) || Number(sTitle.match(/(\d+)/)?.[1] || 0) || null;
      activeSeason = { number: sNum, title: sTitle || (sNum ? `Season ${sNum}` : 'Episodes') };
    }

    if (
      tn === 'episode' ||
      tn === 'tvepisode' ||
      (node.episodeNumber && (node.title || node.name))
    ) {
      const streamCandidate =
        node.playableVideo?.url ||
        node.contentUrl ||
        node.videoUrl ||
        node.streamUrl ||
        null;
      const posterCandidate =
        node.merchStill300?.url ||
        node.stillUrl ||
        node.thumbnailUrl?.url ||
        (typeof node.thumbnailUrl === 'string' ? node.thumbnailUrl : null) ||
        node.image?.url ||
        (typeof node.image === 'string' ? node.image : null);
      upsertEpisode({
        seasonNumber: node.seasonNumber ?? activeSeason.number,
        seasonTitle: activeSeason.title,
        episodeNumber: node.number ?? node.episodeNumber,
        title: node.title || node.name,
        runtimeSec: node.runtimeSec ?? node.durationSec,
        duration: typeof node.duration === 'string' ? parseIsoDuration(node.duration).formatted : '',
        synopsis: node.shortSynopsis || node.description || node.synopsis || '',
        posterUrl: posterCandidate,
        streamUrl: streamCandidate,
        videoId: node.videoId || null,
        source: tn ? `state[${tn}]` : 'state[episode]',
      });
    }

    if (node.mediaTracks && typeof node.mediaTracks === 'object') {
      pushNames(node.mediaTracks.audioTracks, audioLangSet);
      pushNames(node.mediaTracks.subtitles, subtitleSet);
    }
    if (Array.isArray(node.audioTracks)) pushNames(node.audioTracks, audioLangSet);
    if (Array.isArray(node.subtitles)) pushNames(node.subtitles, subtitleSet);

    if (node.actors) pushNames(node.actors, castSet);
    if (node.creators) pushNames(node.creators, creatorSet);
    if (node.directors) pushNames(node.directors, creatorSet);
    if (node.genres) pushNames(node.genres, genreSet);
    if (node.primaryGenres) pushNames(node.primaryGenres, genreSet);
    if (node.coreGenres) pushNames(node.coreGenres, genreSet);
    if (node.contentAdvisory?.reasons) pushNames(node.contentAdvisory.reasons, advisorySet);

    // Related / Recommended video titles (similarVideos / collections)
    if (
      (tn === 'movie' || tn === 'show' || node.boxshot300) &&
      node.title &&
      (node.videoId || node.url) &&
      !node.playableVideo
    ) {
      const posterUrl = resolvePublicUrl(node.boxshot300?.url || node.image?.url || node.poster, effectiveBase);
      const itemUrl = node.url ? resolvePublicUrl(node.url, effectiveBase) : buildTitleUrl(node.videoId);
      const rKey = itemUrl || String(node.videoId || node.title);
      if (posterUrl) {
        addUniqueAsset(imageMap, posterUrl, {
          category: 'image',
          label: node.title,
          width: asSafeNumber(node.boxshot300?.width),
          height: asSafeNumber(node.boxshot300?.height),
          source: 'catalog[artwork]',
        });
      }
      if (rKey && !relatedMap.has(rKey) && relatedMap.size < 60) {
        relatedMap.set(rKey, {
          id: `rel-${relatedMap.size + 1}`,
          title: asSafeText(node.title),
          type: asSafeText(node.__typename || 'Title'),
          posterUrl,
          url: itemUrl,
        });
      }
    }

    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') {
        visitCatalog(val, depth + 1, activeSeason);
      }
    }
  };

  for (const stateObj of parsedStates) visitCatalog(stateObj);
  for (const jld of jsonLd) visitCatalog(jld);

  // Merge SSR DOM episode cards (if present without hydration state)
  if ($) {
    const domSeasonLabel =
      $('[data-uia="season-selector"], select option[selected], [class*="season"] [aria-selected="true"]')
        .first()
        .text()
        .trim() || '';
    $('[data-uia="episode-card"]').each((_, el) => {
      const $ep = $(el);
      const rawTitle = $ep.find('[data-uia="episode-title"]').first().text().trim();
      const numTitleMatch = rawTitle.match(/^(\d+)\.\s*(.+)$/);
      const epNum = numTitleMatch ? Number(numTitleMatch[1]) : null;
      const epTitle = numTitleMatch ? numTitleMatch[2].trim() : rawTitle;
      const img = $ep.find('img').first();
      const posterUrl = resolvePublicUrl(img.attr('src') || img.attr('data-src'), effectiveBase);
      const durText = $ep.find('span').filter((__, sp) => /^\s*(?:\d+h\s*)?\d+m\s*$/i.test($(sp).text())).first().text().trim();
      const synopsis = $ep.find('p').last().text().trim();
      if (epTitle) {
        upsertEpisode({
          seasonTitle: domSeasonLabel || 'Episodes',
          episodeNumber: epNum,
          title: epTitle,
          duration: durText,
          synopsis: synopsis !== rawTitle ? synopsis : '',
          posterUrl,
          source: 'dom[episode-card]',
        });
      }
    });
  }

  const episodes = Array.from(episodeMap.values()).sort((a, b) => {
    const sa = a.seasonNumber ?? 999;
    const sb = b.seasonNumber ?? 999;
    if (sa !== sb) return sa - sb;
    return (a.episodeNumber ?? 999) - (b.episodeNumber ?? 999);
  });

  return {
    episodes,
    catalogMeta: {
      audioLanguages: Array.from(audioLangSet),
      subtitles: Array.from(subtitleSet),
      cast: Array.from(castSet),
      creators: Array.from(creatorSet),
      genres: Array.from(genreSet),
      contentAdvisory: Array.from(advisorySet),
      relatedItems: Array.from(relatedMap.values()),
    },
  };
}

/**
 * Extract font, icon, and image URLs from a CSS block (inline `<style>`, `[style]`, or linked stylesheet).
 * @param {string} cssText
 * @param {string} cssBaseUrl
 * @param {{ imageMap: Map, fontMap?: Map, iconMap?: Map, sourceLabel?: string }} targetMaps
 */
export function extractCssAssets(
  cssText,
  cssBaseUrl,
  { imageMap, fontMap, iconMap, sourceLabel = 'css[url]' } = {}
) {
  if (!cssText || typeof cssText !== 'string') return;
  const cssUrlRegex = /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;

  // 1. Parse @font-face rules first so font-family names attach to font assets
  const fontFaceRegex = /@font-face\s*\{([^}]*)\}/gi;
  let faceMatch;
  while ((faceMatch = fontFaceRegex.exec(cssText)) !== null) {
    const block = faceMatch[1] || '';
    const familyMatch = block.match(/font-family\s*:\s*['"]?([^;'"}]+)['"]?/i);
    const weightMatch = block.match(/font-weight\s*:\s*([^;'"}]+)/i);
    const styleMatch = block.match(/font-style\s*:\s*([^;'"}]+)/i);
    const family = familyMatch ? familyMatch[1].trim() : '';
    const noteParts = [];
    if (weightMatch) noteParts.push(`weight:${weightMatch[1].trim()}`);
    if (styleMatch && styleMatch[1].trim().toLowerCase() !== 'normal') {
      noteParts.push(styleMatch[1].trim());
    }

    let urlMatch;
    cssUrlRegex.lastIndex = 0;
    while ((urlMatch = cssUrlRegex.exec(block)) !== null) {
      const fontUrl = resolvePublicUrl(urlMatch[1], cssBaseUrl);
      if (!fontUrl || !fontMap) continue;
      addUniqueAsset(fontMap, fontUrl, {
        category: 'font',
        label: family || deriveFilename(fontUrl, 'font'),
        note: noteParts.join(' • '),
        source: `${sourceLabel}[@font-face]`,
      });
    }
  }

  // 2. Scan all CSS url(...) declarations
  let match;
  cssUrlRegex.lastIndex = 0;
  while ((match = cssUrlRegex.exec(cssText)) !== null) {
    const cssUrl = resolvePublicUrl(match[1], cssBaseUrl);
    if (!cssUrl) continue;
    const ext = getUrlExtension(cssUrl);
    if (FONT_EXTENSIONS.has(ext)) {
      if (fontMap) {
        addUniqueAsset(fontMap, cssUrl, { category: 'font', source: sourceLabel });
      }
    } else if (iconMap && /(?:icon|sprite|favicon|logo|badge|emoji)/i.test(cssUrl)) {
      addUniqueAsset(iconMap, cssUrl, { category: 'icon', source: sourceLabel });
    } else if (imageMap) {
      addUniqueAsset(imageMap, cssUrl, { category: 'image', source: sourceLabel });
    }
  }
}

/**
 * Extract publicly accessible assets, media, and structured data from an HTML string.
 * @param {string} html
 * @param {string} pageUrl
 * @param {object} responseMeta
 */
export function extractPublicAssets(html, pageUrl, responseMeta = {}) {
  const startedAt = performance.now();
  const $ = cheerio.load(html);

  const rawBase = $('base[href]').first().attr('href');
  const effectiveBase = resolvePublicUrl(rawBase, pageUrl) || pageUrl;

  const title = $('title').first().text().replace(/\s+/g, ' ').trim();
  const description =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';
  const canonical =
    resolvePublicUrl($('link[rel="canonical"]').attr('href'), effectiveBase) ||
    pageUrl;
  const lang = $('html').attr('lang')?.trim() || '';
  const author = $('meta[name="author"]').attr('content')?.trim() || '';
  const keywords = $('meta[name="keywords"]').attr('content')?.trim() || '';
  const robots = $('meta[name="robots"]').attr('content')?.trim() || '';

  const openGraph = {};
  const twitter = {};
  const allMeta = [];

  $('meta').each((_, el) => {
    const $el = $(el);
    const name = $el.attr('name')?.trim() || '';
    const property = $el.attr('property')?.trim() || '';
    const httpEquiv = $el.attr('http-equiv')?.trim() || '';
    const content = $el.attr('content')?.trim() || '';
    const charset = $el.attr('charset')?.trim() || '';

    if (property.startsWith('og:') && content) {
      openGraph[property] = content;
    }
    if ((name.startsWith('twitter:') || property.startsWith('twitter:')) && content) {
      twitter[name || property] = content;
    }
    if (name || property || httpEquiv || charset) {
      allMeta.push({
        key: name || property || httpEquiv || 'charset',
        value: content || charset,
      });
    }
  });

  const jsonLd = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    try {
      jsonLd.push(JSON.parse(raw));
    } catch {
      jsonLd.push({ rawParseError: true, snippet: raw.slice(0, 500) });
    }
  });

  const imageMap = new Map();
  const videoMap = new Map();
  const audioMap = new Map();
  const documentMap = new Map();
  const fontMap = new Map();
  const iconMap = new Map();
  const videoLinkMap = new Map();
  const sourceAssetMap = new Map();
  const linkMap = new Map();
  const embeds = [];
  const inlineSvgs = [];

  // Parse JSON-LD for embedded MediaObjects
  extractJsonLdMedia(jsonLd, effectiveBase, {
    imageMap,
    videoMap,
    audioMap,
    documentMap,
  });

  // Helper to extract the visible text/caption associated with a media element on the website
  const extractElementCaption = ($el) => {
    const direct =
      $el.attr('alt')?.trim() ||
      $el.attr('title')?.trim() ||
      $el.attr('aria-label')?.trim() ||
      $el.attr('data-caption')?.trim() ||
      $el.attr('data-title')?.trim() ||
      '';
    if (direct) return direct;

    const $figCap = $el.closest('figure').find('figcaption').first();
    const figText = $figCap.text().replace(/\s+/g, ' ').trim();
    if (figText) return figText.slice(0, 180);

    const $link = $el.closest('a');
    if ($link.length) {
      const linkLabel =
        $link.attr('title')?.trim() ||
        $link.attr('aria-label')?.trim() ||
        $link.text().replace(/\s+/g, ' ').trim();
      if (linkLabel && linkLabel.length <= 180) return linkLabel;
    }

    const $card = $el.closest(
      'article, .card, [class*="card"], [class*="item"], [class*="video"], [class*="thumb"], li'
    );
    if ($card.length) {
      const heading = $card
        .find('h1, h2, h3, h4, h5, .title, [class*="title"], [class*="caption"], [class*="name"]')
        .first()
        .text()
        .replace(/\s+/g, ' ')
        .trim();
      if (heading && heading.length <= 180) return heading;
    }
    return '';
  };

  // 1. Images: <img> (all lazy & src attributes + srcset + data:image URIs),
  // <picture>, meta tags, icons, preload links, <svg><image>, <style> url(...), inline styles
  let inlineDataCounter = 0;
  $('img').each((_, el) => {
    const $el = $(el);
    const alt = extractElementCaption($el);
    const width = $el.attr('width') || null;
    const height = $el.attr('height') || null;

    for (const attr of IMG_DATA_ATTRS) {
      const rawAttr = $el.attr(attr);
      const dataUri = parseImageDataUri(rawAttr, inlineDataCounter + 1);
      if (dataUri) {
        inlineDataCounter += 1;
        addUniqueAsset(imageMap, dataUri.url, {
          category: 'image',
          label: alt || 'Inline Data-URI Image',
          width,
          height,
          filename: dataUri.filename,
          extension: dataUri.extension,
          mimeType: dataUri.mimeType,
          isDataUri: true,
          source: `img[${attr}:data-uri]`,
        });
        continue;
      }

      const candidate = resolvePublicUrl(rawAttr, effectiveBase);
      addUniqueAsset(imageMap, candidate, {
        category: 'image',
        label: alt,
        width,
        height,
        source: `img[${attr}]`,
      });
    }

    for (const attr of ['srcset', 'data-srcset', 'data-lazy-srcset']) {
      for (const candidate of parseSrcset($el.attr(attr))) {
        const candidateUrl = resolvePublicUrl(candidate.url, effectiveBase);
        addUniqueAsset(imageMap, candidateUrl, {
          category: 'image',
          label: alt ? `${alt} (${candidate.descriptor || attr})` : candidate.descriptor,
          descriptor: candidate.descriptor,
          source: `img[${attr}]`,
        });
      }
    }
  });

  $('picture source').each((_, el) => {
    const $el = $(el);
    const mimeType = $el.attr('type')?.trim() || '';
    for (const attr of ['srcset', 'data-srcset', 'data-lazy-srcset']) {
      for (const candidate of parseSrcset($el.attr(attr))) {
        const candidateUrl = resolvePublicUrl(candidate.url, effectiveBase);
        addUniqueAsset(imageMap, candidateUrl, {
          category: 'image',
          mimeType,
          label: candidate.descriptor || mimeType,
          descriptor: candidate.descriptor,
          source: 'picture>source',
        });
      }
    }
    for (const attr of ['src', 'data-src']) {
      const candidateUrl = resolvePublicUrl($el.attr(attr), effectiveBase);
      addUniqueAsset(imageMap, candidateUrl, {
        category: 'image',
        mimeType,
        label: mimeType,
        source: `picture>source[${attr}]`,
      });
    }
  });

  $('link[rel*="icon"], link[rel="image_src"], link[rel="mask-icon"]').each((_, el) => {
    const $el = $(el);
    const rel = $el.attr('rel') || 'icon';
    const sizes = $el.attr('sizes') || '';
    const iconUrl = resolvePublicUrl($el.attr('href'), effectiveBase);
    addUniqueAsset(iconMap, iconUrl, {
      category: 'icon',
      label: sizes ? `${rel} (${sizes})` : rel,
      mimeType: $el.attr('type') || '',
      source: 'link[icon]',
    });
  });

  $('meta[name="msapplication-TileImage"]').each((_, el) => {
    const iconUrl = resolvePublicUrl($(el).attr('content'), effectiveBase);
    addUniqueAsset(iconMap, iconUrl, {
      category: 'icon',
      label: 'msapplication-TileImage',
      source: 'meta[tile-icon]',
    });
  });

  $('link[rel="manifest"], meta[name="msapplication-config"]').each((_, el) => {
    const raw = $(el).attr('href') || $(el).attr('content');
    const docUrl = resolvePublicUrl(raw, effectiveBase);
    addUniqueAsset(documentMap, docUrl, {
      category: 'document',
      label: $(el).attr('rel') || $(el).attr('name') || 'manifest',
      source: 'link[manifest]',
    });
  });

  $('link[rel="preload"][href]').each((_, el) => {
    const $el = $(el);
    const asAttr = ($el.attr('as') || '').toLowerCase();
    const href = resolvePublicUrl($el.attr('href'), effectiveBase);
    if (!href) return;
    if (asAttr === 'image') {
      addUniqueAsset(imageMap, href, { category: 'image', mimeType: $el.attr('type') || '', source: 'link[preload]' });
    } else if (asAttr === 'video') {
      addUniqueAsset(videoMap, href, { category: 'video', mimeType: $el.attr('type') || '', source: 'link[preload]' });
    } else if (asAttr === 'audio') {
      addUniqueAsset(audioMap, href, { category: 'audio', mimeType: $el.attr('type') || '', source: 'link[preload]' });
    } else if (asAttr === 'font') {
      addUniqueAsset(fontMap, href, { category: 'font', mimeType: $el.attr('type') || '', source: 'link[preload:font]' });
    }
  });

  $('svg image').each((_, el) => {
    const $el = $(el);
    const href = resolvePublicUrl($el.attr('href') || $el.attr('xlink:href'), effectiveBase);
    addUniqueAsset(imageMap, href, { category: 'image', source: 'svg>image' });
  });

  $('svg use').each((_, el) => {
    const $el = $(el);
    const rawHref = $el.attr('href') || $el.attr('xlink:href') || '';
    if (!rawHref || rawHref.startsWith('#')) return;
    const spriteUrl = resolvePublicUrl(rawHref.split('#')[0], effectiveBase);
    addUniqueAsset(iconMap, spriteUrl, {
      category: 'icon',
      label: rawHref.includes('#') ? `Sprite #${rawHref.split('#')[1]}` : 'SVG Sprite',
      source: 'svg>use',
    });
  });

  for (const attr of ['data-bg', 'data-background', 'data-background-image']) {
    $(`[${attr}]`).each((_, el) => {
      const bgUrl = resolvePublicUrl($(el).attr(attr), effectiveBase);
      addUniqueAsset(imageMap, bgUrl, { category: 'image', source: `[${attr}]` });
    });
  }

  for (const key of ['og:image', 'og:image:url', 'og:image:secure_url']) {
    if (openGraph[key]) {
      addUniqueAsset(imageMap, resolvePublicUrl(openGraph[key], effectiveBase), {
        category: 'image',
        label: openGraph['og:image:alt'] || key,
        width: openGraph['og:image:width'] || null,
        height: openGraph['og:image:height'] || null,
        source: key,
      });
    }
  }
  for (const key of ['twitter:image', 'twitter:image:src']) {
    if (twitter[key]) {
      addUniqueAsset(imageMap, resolvePublicUrl(twitter[key], effectiveBase), {
        category: 'image',
        label: key,
        source: key,
      });
    }
  }

  $('style').each((_, el) => {
    extractCssAssets($(el).text(), effectiveBase, {
      imageMap,
      fontMap,
      iconMap,
      sourceLabel: 'style[url]',
    });
  });

  $('[style*="url("]').each((_, el) => {
    extractCssAssets($(el).attr('style') || '', effectiveBase, {
      imageMap,
      fontMap,
      iconMap,
      sourceLabel: 'inline-style[url]',
    });
  });

  // Inline <svg> elements
  $('svg').each((idx, el) => {
    if (inlineSvgs.length >= 100) return false;
    const $svg = $(el);
    const markup = $.html(el);
    if (!markup || markup.length > 100_000) return;
    inlineSvgs.push({
      id: `svg-${idx + 1}`,
      filename: `vector-${idx + 1}.svg`,
      viewBox: $svg.attr('viewBox') || '',
      width: $svg.attr('width') || '',
      height: $svg.attr('height') || '',
      ariaLabel: $svg.attr('aria-label') || $svg.find('title').first().text().trim() || '',
      byteLength: Buffer.byteLength(markup, 'utf8'),
      markup,
    });
  });

  // 2. Videos: <video>, <video><source>, data-video attributes, posters, og:video
  const VIDEO_DATA_ATTRS = [
    'src',
    'data-src',
    'data-video-src',
    'data-lazy-src',
    'data-url',
    'data-mp4',
    'data-webm',
    'data-hls',
    'data-stream',
  ];

  $('video').each((_, el) => {
    const $el = $(el);
    const width = $el.attr('width') || null;
    const height = $el.attr('height') || null;
    const videoCaption = extractElementCaption($el);
    const posterUrl = resolvePublicUrl(
      $el.attr('poster') || $el.attr('data-poster'),
      effectiveBase
    );
    if (posterUrl) {
      addUniqueAsset(imageMap, posterUrl, {
        category: 'image',
        label: videoCaption || 'Video poster',
        source: 'video[poster]',
      });
    }

    for (const attr of VIDEO_DATA_ATTRS) {
      const src = resolvePublicUrl($el.attr(attr), effectiveBase);
      if (src) {
        const ext = getUrlExtension(src);
        const isStream =
          STREAM_MANIFEST_EXTENSIONS.has(ext) || attr === 'data-hls';
        addUniqueAsset(videoMap, src, {
          category: 'video',
          label: videoCaption,
          width,
          height,
          poster: posterUrl,
          isStreamManifest: isStream,
          note: isStream
            ? 'Adaptive stream manifest — inspect manifest for variants & period (DRM streams are not unpacked).'
            : '',
          source: `video[${attr}]`,
        });
      }
    }

    $el.find('source').each((__, srcEl) => {
      const $srcEl = $(srcEl);
      for (const attr of VIDEO_DATA_ATTRS) {
        const sourceUrl = resolvePublicUrl($srcEl.attr(attr), effectiveBase);
        if (!sourceUrl) continue;
        const ext = getUrlExtension(sourceUrl);
        const isStream =
          STREAM_MANIFEST_EXTENSIONS.has(ext) || attr === 'data-hls';
        addUniqueAsset(videoMap, sourceUrl, {
          category: 'video',
          mimeType: $srcEl.attr('type')?.trim() || '',
          width,
          height,
          label:
            videoCaption ||
            $srcEl.attr('label')?.trim() ||
            $srcEl.attr('data-quality')?.trim() ||
            $srcEl.attr('res')?.trim() ||
            '',
          descriptor:
            $srcEl.attr('data-quality')?.trim() ||
            $srcEl.attr('res')?.trim() ||
            $srcEl.attr('size')?.trim() ||
            $srcEl.attr('label')?.trim() ||
            '',
          poster: posterUrl,
          isStreamManifest: isStream,
          note: isStream
            ? 'Adaptive stream manifest — inspect manifest for variants & period (DRM streams are not unpacked).'
            : '',
          source: `video>source[${attr}]`,
        });
      }
    });

    $el.find('track[src]').each((__, trEl) => {
      const $tr = $(trEl);
      const trackUrl = resolvePublicUrl($tr.attr('src'), effectiveBase);
      if (trackUrl) {
        addUniqueAsset(documentMap, trackUrl, {
          category: 'document',
          label: $tr.attr('label')?.trim() || $tr.attr('srclang')?.trim() || 'Subtitles',
          source: 'video>track',
        });
      }
    });
  });

  for (const attr of ['data-video-url', 'data-mp4', 'data-webm', 'data-hls']) {
    $(`[${attr}]`).each((_, el) => {
      if (el.tagName?.toLowerCase() === 'video' || el.tagName?.toLowerCase() === 'source') return;
      const vidUrl = resolvePublicUrl($(el).attr(attr), effectiveBase);
      if (!vidUrl) return;
      const ext = getUrlExtension(vidUrl);
      const isStream = STREAM_MANIFEST_EXTENSIONS.has(ext) || attr === 'data-hls';
      addUniqueAsset(videoMap, vidUrl, {
        category: 'video',
        isStreamManifest: isStream,
        source: `[${attr}]`,
      });
    });
  }

  for (const key of ['og:video', 'og:video:url', 'og:video:secure_url']) {
    if (openGraph[key]) {
      const vUrl = resolvePublicUrl(openGraph[key], effectiveBase);
      const ext = vUrl ? getUrlExtension(vUrl) : '';
      addUniqueAsset(videoMap, vUrl, {
        category: 'video',
        mimeType: openGraph['og:video:type'] || '',
        width: openGraph['og:video:width'] || null,
        height: openGraph['og:video:height'] || null,
        isStreamManifest: STREAM_MANIFEST_EXTENSIONS.has(ext),
        source: key,
      });
    }
  }

  // 3. Audio: <audio>, <audio><source>, og:audio
  $('audio').each((_, el) => {
    const $el = $(el);
    for (const attr of ['src', 'data-src']) {
      const src = resolvePublicUrl($el.attr(attr), effectiveBase);
      addUniqueAsset(audioMap, src, {
        category: 'audio',
        source: `audio[${attr}]`,
      });
    }

    $el.find('source').each((__, srcEl) => {
      const $srcEl = $(srcEl);
      const sourceUrl = resolvePublicUrl($srcEl.attr('src') || $srcEl.attr('data-src'), effectiveBase);
      addUniqueAsset(audioMap, sourceUrl, {
        category: 'audio',
        mimeType: $srcEl.attr('type')?.trim() || '',
        source: 'audio>source',
      });
    });
  });

  for (const key of ['og:audio', 'og:audio:url', 'og:audio:secure_url']) {
    if (openGraph[key]) {
      addUniqueAsset(audioMap, resolvePublicUrl(openGraph[key], effectiveBase), {
        category: 'audio',
        mimeType: openGraph['og:audio:type'] || '',
        source: key,
      });
    }
  }

  // 4. Embedded frames/objects + video embed classification
  const videoEmbeds = [];
  const isVideoEmbedUrl = (urlStr) => {
    const lower = urlStr.toLowerCase();
    return (
      /(?:youtube\.com\/embed|youtube-nocookie\.com\/embed|player\.vimeo\.com|dailymotion\.com\/embed|twitch\.tv|videodelivery\.net|cloudflarestream\.com|jwplatform\.com|streamable\.com|loom\.com\/embed|wistia\.|brightcove|kaltura|vidyard|bitchute\.com\/embed|rumble\.com\/embed|odysee\.com\/.*embed|archive\.org\/embed|tiktok\.com\/embed|\/embed\/|\/player\/)/i.test(
        lower
      ) ||
      VIDEO_EXTENSIONS.has(getUrlExtension(urlStr)) ||
      STREAM_MANIFEST_EXTENSIONS.has(getUrlExtension(urlStr))
    );
  };

  $('iframe[src], iframe[data-src], embed[src], object[data]').each((_, el) => {
    if (embeds.length >= 100) return false;
    const $el = $(el);
    const raw = $el.attr('src') || $el.attr('data-src') || $el.attr('data');
    const url = resolvePublicUrl(raw, effectiveBase);
    if (!url) return;
    const embedObj = {
      id: `embed-${embeds.length + 1}`,
      tag: el.tagName?.toLowerCase() || 'iframe',
      url,
      title: $el.attr('title')?.trim() || '',
      width: $el.attr('width') || null,
      height: $el.attr('height') || null,
    };
    embeds.push(embedObj);
    if (isVideoEmbedUrl(url)) {
      videoEmbeds.push(embedObj);
    }
  });

  // 5. Feeds, stylesheets, scripts
  $('link[rel="alternate"]').each((_, el) => {
    const $el = $(el);
    const type = $el.attr('type')?.trim() || '';
    const href = resolvePublicUrl($el.attr('href'), effectiveBase);
    if (
      href &&
      (type.includes('rss') || type.includes('atom') || type.includes('json') || type.includes('xml'))
    ) {
      addUniqueAsset(documentMap, href, {
        category: 'document',
        label: $el.attr('title')?.trim() || type,
        mimeType: type,
        source: 'link[alternate]',
      });
    }
  });

  $('link[rel="stylesheet"]').each((_, el) => {
    const href = resolvePublicUrl($(el).attr('href'), effectiveBase);
    addUniqueAsset(sourceAssetMap, href, {
      category: 'source',
      mimeType: 'text/css',
      source: 'link[stylesheet]',
    });
    if (
      href &&
      /(?:fonts\.googleapis\.com|fonts\.bunny\.net|use\.typekit\.net|fast\.fonts\.net|api\.fontshare\.com|fonts\.cdnfonts\.com)/i.test(
        href
      )
    ) {
      addUniqueAsset(fontMap, href, {
        category: 'font',
        label: 'Webfont CSS Stylesheet',
        mimeType: 'text/css',
        source: 'link[font-stylesheet]',
      });
    }
  });

  $('script[src]').each((_, el) => {
    const src = resolvePublicUrl($(el).attr('src'), effectiveBase);
    addUniqueAsset(sourceAssetMap, src, {
      category: 'source',
      mimeType: 'application/javascript',
      source: 'script[src]',
    });
  });

  // 6. Anchor links: classify direct media / data links + general links (up to 1500)
  $('a[href]').each((_, el) => {
    const $el = $(el);
    const href = resolvePublicUrl($el.attr('href'), effectiveBase);
    if (!href) return;
    const text = $el.text().replace(/\s+/g, ' ').trim();
    const ext = getUrlExtension(href);

    if (IMAGE_EXTENSIONS.has(ext)) {
      addUniqueAsset(imageMap, href, {
        category: 'image',
        label: text,
        source: 'a[href]',
      });
    } else if (VIDEO_EXTENSIONS.has(ext) || STREAM_MANIFEST_EXTENSIONS.has(ext)) {
      addUniqueAsset(videoMap, href, {
        category: 'video',
        label: text,
        isStreamManifest: STREAM_MANIFEST_EXTENSIONS.has(ext),
        source: 'a[href]',
      });
    } else if (AUDIO_EXTENSIONS.has(ext)) {
      addUniqueAsset(audioMap, href, {
        category: 'audio',
        label: text,
        source: 'a[href]',
      });
    } else if (FONT_EXTENSIONS.has(ext)) {
      addUniqueAsset(fontMap, href, {
        category: 'font',
        label: text,
        source: 'a[href]',
      });
    } else if (DATA_DOC_EXTENSIONS.has(ext)) {
      addUniqueAsset(documentMap, href, {
        category: 'document',
        label: text,
        source: 'a[href]',
      });
    } else if (videoLinkMap.size < 300) {
      // Detect real linked video cards (require poster or duration or specific item slug/query, skip generic nav links like /watch)
      const looksLikeSpecificVideoHref =
        /(?:[?&](?:v|viewkey|video_id|clip_id)=[^&]+|\/(?:video|videos|clip|clips|trailer|trailers|episode|episodes|watch|videoplayer)\/[a-zA-Z0-9_-]{2,})/i.test(
          href
        );
      const isGenericNavHref = /^https?:\/\/[^/]+\/(?:watch|videos?|movies?|tv|browse|explore|live)\/?$/i.test(
        href
      );
      const $card = $el.closest('article, [class*="video"], [class*="card"], [class*="item"], [class*="thumb"], li');
      const cardScope = $card.length ? $card : $el;
      const cardClass = ($card.attr('class') || '').toLowerCase();
      const isPlainListCitation = $card.length && $card.is('li') && !/(?:video|thumb|clip|watch|media|card)/.test(cardClass);
      const $thumbImg = cardScope.find('img').first();
      const posterRaw =
        $thumbImg.attr('data-src') ||
        $thumbImg.attr('data-lazy-src') ||
        $thumbImg.attr('data-original') ||
        $thumbImg.attr('src') ||
        '';
      const posterUrl = resolvePublicUrl(posterRaw, effectiveBase);
      const durationBadgeText = cardScope
        .find('[class*="duration"], [class*="length"], time')
        .first()
        .text()
        .trim();
      const durationText =
        durationBadgeText ||
        (!isPlainListCitation
          ? cardScope.text().match(/\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b/)?.[0] || ''
          : '');
      const hasDuration = /^\d{1,2}:\d{2}(?::\d{2})?$/.test(durationText);
      const hasVideoCardSignal =
        Boolean(durationBadgeText) || /(?:video|thumb|clip|watch|player)/.test(cardClass);
      const qualifiedVideoCard =
        !isGenericNavHref &&
        ((looksLikeSpecificVideoHref && (posterUrl || hasDuration || text.length >= 6)) ||
          (hasDuration && posterUrl && hasVideoCardSignal && !isPlainListCitation));
      if (qualifiedVideoCard && !videoLinkMap.has(href)) {
        const cardTitle =
          $el.attr('title')?.trim() ||
          $thumbImg.attr('alt')?.trim() ||
          text ||
          deriveFilename(href, 'video-page');
        if (
          cardTitle &&
          !/^(?:home|login|sign in|sign up|next|prev|ways to watch|watch free|more info|page \d+)$/i.test(
            cardTitle
          )
        ) {
          videoLinkMap.set(href, {
            id: `vlink-${videoLinkMap.size + 1}`,
            url: href,
            title: cardTitle.slice(0, 180),
            poster: posterUrl || null,
            duration: hasDuration ? durationText.slice(0, 20) : '',
            source: 'video-card-link',
          });
        }
      }
    }

    if (linkMap.size < 1500 && !linkMap.has(href)) {
      let isExternal = false;
      try {
        isExternal = new URL(href).hostname !== new URL(effectiveBase).hostname;
      } catch {
        isExternal = false;
      }
      linkMap.set(href, {
        id: `link-${linkMap.size + 1}`,
        url: href,
        text: text || href,
        isExternal,
      });
    }
  });

  // 7. Fallback media inside <noscript> and <template> blocks (often holds lazy/rendered media cards)
  const scanFragmentContainer = ($frag, labelPrefix) => {
    $frag('img').each((__, imgEl) => {
      const $img = $frag(imgEl);
      const src = resolvePublicUrl(
        $img.attr('src') || $img.attr('data-src') || $img.attr('data-original'),
        effectiveBase
      );
      addUniqueAsset(imageMap, src, {
        category: 'image',
        label: $img.attr('alt')?.trim() || '',
        width: $img.attr('width') || null,
        height: $img.attr('height') || null,
        source: `${labelPrefix}>img`,
      });
    });
    $frag('video, video source').each((__, vEl) => {
      const $v = $frag(vEl);
      const src = resolvePublicUrl($v.attr('src') || $v.attr('data-src'), effectiveBase);
      addUniqueAsset(videoMap, src, {
        category: 'video',
        mimeType: $v.attr('type')?.trim() || '',
        poster: resolvePublicUrl($v.attr('poster') || '', effectiveBase),
        source: `${labelPrefix}>video`,
      });
    });
    $frag('audio, audio source').each((__, aEl) => {
      const $a = $frag(aEl);
      const src = resolvePublicUrl($a.attr('src') || $a.attr('data-src'), effectiveBase);
      addUniqueAsset(audioMap, src, {
        category: 'audio',
        mimeType: $a.attr('type')?.trim() || '',
        source: `${labelPrefix}>audio`,
      });
    });
    $frag('iframe[src], iframe[data-src]').each((__, fEl) => {
      const url = resolvePublicUrl($frag(fEl).attr('src') || $frag(fEl).attr('data-src'), effectiveBase);
      if (url && isVideoEmbedUrl(url) && !videoEmbeds.some((e) => e.url === url)) {
        videoEmbeds.push({
          id: `embed-${embeds.length + videoEmbeds.length + 1}`,
          tag: 'iframe',
          url,
          title: $frag(fEl).attr('title')?.trim() || '',
          width: $frag(fEl).attr('width') || null,
          height: $frag(fEl).attr('height') || null,
        });
      }
    });
  };

  $('noscript, template').each((_, el) => {
    const inner = $(el).html();
    if (!inner || inner.length > 200_000) return;
    const tagName = el.tagName?.toLowerCase() || 'noscript';
    scanFragmentContainer(cheerio.load(inner), tagName);
  });

  // 8. Embedded JSON payloads (<script type="application/json">) & public media URLs in scripts
  const embeddedJson = [];
  const scriptMediaRegex =
    /(?:https?:)?\/\/[^\s"'<>\\`]+?\.(?:png|jpe?g|webp|avif|gif|svg|ico|bmp|tiff?|mp4|webm|ogv|mov|m4v|m3u8|mpd|mp3|wav|ogg|m4a|flac|aac|opus|aep|eps|psd|ai|fig|sketch|xd|cdr|lottie|tgs|blend|glb|gltf|obj|fbx|stl|pdf|docx|xlsx|pptx|csv|tsv|json|xml|zip|7z|rar|woff2?|ttf|otf)(?:\?[^\s"'<>\\`]*)?/gi;

  const scriptRelPathRegex =
    /["'](\/[^"'\s<>\\`]+?\.(?:png|jpe?g|webp|avif|gif|svg|ico|mp4|webm|ogv|mov|m4v|m3u8|mpd|mp3|wav|ogg|m4a|flac|aep|eps|psd|ai|fig|lottie|glb|gltf|pdf|csv|json|xml|zip)(?:\?[^"'\s<>\\`]*)?)["']/gi;

  const classifyScriptUrl = (rawUrl, extraMeta = {}) => {
    const candidate = resolvePublicUrl(rawUrl, effectiveBase);
    if (!candidate) return;
    const ext = getUrlExtension(candidate);
    if (IMAGE_EXTENSIONS.has(ext)) {
      addUniqueAsset(imageMap, candidate, { category: 'image', source: 'script[url]' });
    } else if (VIDEO_EXTENSIONS.has(ext) || STREAM_MANIFEST_EXTENSIONS.has(ext)) {
      addUniqueAsset(videoMap, candidate, {
        category: 'video',
        isStreamManifest: STREAM_MANIFEST_EXTENSIONS.has(ext),
        source: 'script[url]',
        ...extraMeta,
      });
    } else if (AUDIO_EXTENSIONS.has(ext)) {
      addUniqueAsset(audioMap, candidate, { category: 'audio', source: 'script[url]', ...extraMeta });
    } else if (FONT_EXTENSIONS.has(ext)) {
      addUniqueAsset(fontMap, candidate, { category: 'font', source: 'script[url]' });
    } else if (DATA_DOC_EXTENSIONS.has(ext)) {
      addUniqueAsset(documentMap, candidate, { category: 'document', source: 'script[url]' });
    }
  };

  /**
   * Extract nearby title, runtime/duration, and poster metadata around a video URL inside inline script JSON/JS.
   */
  const extractScriptVideoMeta = (sourceText, matchIdx, matchLen) => {
    const start = Math.max(0, matchIdx - 500);
    const end = Math.min(sourceText.length, matchIdx + matchLen + 450);
    // Constrain to the enclosing record block if __typename / Supplemental / VideoObject markers exist
    let slice = sourceText.slice(start, end);
    const relOffset = matchIdx - start;
    const before = slice.slice(0, relOffset);
    const after = slice.slice(relOffset + matchLen);

    const markerMatches = [...before.matchAll(/"__typename"\s*:\s*"(?:Supplemental|Video)"|\{"@type"\s*:\s*"VideoObject"/g)];
    const lastRecordStart = markerMatches.length
      ? markerMatches[markerMatches.length - 1].index
      : -1;
    const scopedBefore = lastRecordStart >= 0 ? before.slice(lastRecordStart) : before.slice(-360);
    const nextRecordIdx = after.search(/\},\s*\{\s*"__typename"/);
    const scopedAfter = nextRecordIdx >= 0 ? after.slice(0, nextRecordIdx) : after.slice(0, 320);

    // Prefer title/name/runtime in scopedAfter first (e.g. playableVideo precedes title/runtimeSec in Supplemental objects)
    const titleMatch =
      scopedAfter.match(/"(?:title|name|headline)"\s*:\s*"([^"\\]{2,180})"/) ||
      scopedBefore.match(/"(?:title|name|headline)"\s*:\s*"([^"\\]{2,180})"/);
    const runtimeMatch =
      scopedAfter.match(/"(?:runtimeSec|durationSec|lengthSeconds|duration)"\s*:\s*(\d+)/) ||
      scopedBefore.match(/"(?:runtimeSec|durationSec|lengthSeconds|duration)"\s*:\s*(\d+)/);
    const isoDurMatch =
      scopedAfter.match(/"duration"\s*:\s*"(PT[^"]+)"/) ||
      scopedBefore.match(/"duration"\s*:\s*"(PT[^"]+)"/);
    const posterCandidates = [...scopedBefore.matchAll(/https?:\/\/[^"'\s<>\\]+?\.(?:jpe?g|png|webp|avif)(?:\?[^"'\s<>\\]*)?/gi)];
    const posterUrl = posterCandidates.length
      ? resolvePublicUrl(posterCandidates[posterCandidates.length - 1][0], effectiveBase)
      : null;

    let duration = '';
    if (runtimeMatch) {
      duration = formatDurationSeconds(Number(runtimeMatch[1]));
    } else if (isoDurMatch) {
      duration = parseIsoDuration(isoDurMatch[1]).formatted;
    }

    const typeMatch = scopedAfter.match(/"type"\s*:\s*"([A-Z0-9_]{3,32})"/);
    return {
      label: titleMatch?.[1]?.trim() || '',
      duration,
      poster: posterUrl,
      note: typeMatch?.[1] ? typeMatch[1].replace(/_/g, ' ') : '',
    };
  };

  $('script').each((_, el) => {
    const $s = $(el);
    const type = ($s.attr('type') || '').toLowerCase();
    const id = $s.attr('id') || '';
    const raw = $s.text().trim();
    if (!raw) return;

    if (type === 'application/json') {
      try {
        const parsed = JSON.parse(raw);
        if (raw.length > 60_000) {
          embeddedJson.push({
            id: id || `json-${embeddedJson.length + 1}`,
            byteLength: Buffer.byteLength(raw, 'utf8'),
            truncated: true,
            preview: raw.slice(0, 16_000),
          });
        } else {
          embeddedJson.push({
            id: id || `json-${embeddedJson.length + 1}`,
            data: parsed,
          });
        }
        extractJsonLdMedia(parsed, effectiveBase, {
          imageMap,
          videoMap,
          audioMap,
          documentMap,
        });
      } catch {
        // Ignore non-JSON script blocks
      }
    }

    if (raw.length <= 3_000_000) {
      const normalizedRaw = decodeScriptEscapes(raw);

      if (type !== 'application/json') {
        const assignedStates = parseJsAssignedJsonObjects(normalizedRaw);
        for (const st of assignedStates) {
          if (st.byteLength > 60_000) {
            embeddedJson.push({
              id: st.id,
              byteLength: st.byteLength,
              truncated: true,
              preview: JSON.stringify(st.data).slice(0, 16_000),
              _parsed: st.data,
            });
          } else {
            embeddedJson.push({
              id: st.id,
              data: st.data,
            });
          }
          extractJsonLdMedia(st.data, effectiveBase, {
            imageMap,
            videoMap,
            audioMap,
            documentMap,
          });
        }
      }

      let match;
      scriptMediaRegex.lastIndex = 0;
      while ((match = scriptMediaRegex.exec(normalizedRaw)) !== null) {
        const candidateUrl = resolvePublicUrl(match[0], effectiveBase);
        if (!candidateUrl) continue;
        const ext = getUrlExtension(candidateUrl);
        const isVid = VIDEO_EXTENSIONS.has(ext) || STREAM_MANIFEST_EXTENSIONS.has(ext);
        const extraMeta = isVid
          ? extractScriptVideoMeta(normalizedRaw, match.index, match[0].length)
          : {};
        classifyScriptUrl(candidateUrl, extraMeta);
      }
      scriptRelPathRegex.lastIndex = 0;
      while ((match = scriptRelPathRegex.exec(normalizedRaw)) !== null) {
        classifyScriptUrl(match[1]);
      }

      // Catch JS player playlist objects whose stream URLs omit file extensions
      const jsVideoPropRegex =
        /(?:["']?(?:file|src|url|video_url|stream_url|hd_url|sd_url|hls_url)["']?\s*:\s*["'](https?:\/\/[^"'\s<>\\]+)["'])/gi;
      while ((match = jsVideoPropRegex.exec(normalizedRaw)) !== null) {
        const candidateUrl = resolvePublicUrl(match[1], effectiveBase);
        if (!candidateUrl) continue;
        const ctxWindow = normalizedRaw.slice(
          Math.max(0, match.index - 120),
          Math.min(normalizedRaw.length, match.index + match[0].length + 180)
        );
        if (
          /(?:video\/|mp4|webm|m3u8|mpd|1080p|720p|480p|360p|video_url|stream_url|hd_url|sd_url)/i.test(
            ctxWindow
          )
        ) {
          const ext = getUrlExtension(candidateUrl);
          if (!IMAGE_EXTENSIONS.has(ext) && !DATA_DOC_EXTENSIONS.has(ext)) {
            const qualMatch = ctxWindow.match(
              /(?:label|quality|res|definition)["']?\s*:\s*["']([^"']{1,30})["']/i
            );
            addUniqueAsset(videoMap, candidateUrl, {
              category: 'video',
              quality: qualMatch?.[1] || '',
              isStreamManifest: STREAM_MANIFEST_EXTENSIONS.has(ext),
              source: 'script[player-config]',
            });
          }
        }
      }
    }
  });

  // 9. Extract full readable page content (headings, paragraphs, lists, text)
  const headings = [];
  $('h1, h2, h3, h4, h5, h6').each((_, el) => {
    if (headings.length >= 300) return false;
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (!text) return;
    headings.push({
      level: el.tagName?.toLowerCase() || 'h2',
      text,
    });
  });

  const paragraphs = [];
  $('p, li, blockquote, figcaption').each((_, el) => {
    if (paragraphs.length >= 600) return false;
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text.length < 15) return;
    paragraphs.push(text);
  });

  const $bodyClone = $('body').clone();
  $bodyClone.find('script, style, noscript, svg').remove();
  let plainText = $bodyClone
    .text()
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim()
    .slice(0, 200_000);

  const parsedStates = embeddedJson
    .map((entry) => entry._parsed || entry.data)
    .filter(Boolean);
  for (const entry of embeddedJson) {
    if ('_parsed' in entry) delete entry._parsed;
  }

  const { episodes, catalogMeta } = extractStructuredCatalog({
    jsonLd,
    parsedStates,
    $,
    effectiveBase,
    imageMap,
    videoMap,
  });

  // Merge dynamic/hydrated Season, Episode, Track, and Detail text missing from SSR DOM into plainText
  const dynamicLines = [];
  if (episodes.length > 0) {
    let lastSeason = '';
    for (const ep of episodes) {
      if (ep.seasonTitle && ep.seasonTitle !== lastSeason) {
        lastSeason = ep.seasonTitle;
        if (!plainText.includes(ep.seasonTitle)) {
          dynamicLines.push(`\n[${ep.seasonTitle}]`);
        }
      }
      const line = `${ep.episodeNumber ? `${ep.episodeNumber}. ` : ''}${ep.title}${ep.duration ? ` (${ep.duration})` : ''}${ep.synopsis ? ` — ${ep.synopsis}` : ''}`;
      if (!plainText.includes(ep.title)) {
        dynamicLines.push(line);
      }
    }
  }
  if (catalogMeta.audioLanguages.length > 0 && !plainText.includes(catalogMeta.audioLanguages[0])) {
    dynamicLines.push(`Audio Languages: ${catalogMeta.audioLanguages.join(', ')}`);
  }
  if (catalogMeta.subtitles.length > 0) {
    dynamicLines.push(`Subtitles: ${catalogMeta.subtitles.join(', ')}`);
  }
  if (catalogMeta.cast.length > 0 && !plainText.includes(catalogMeta.cast[0])) {
    dynamicLines.push(`Cast: ${catalogMeta.cast.join(', ')}`);
  }
  if (catalogMeta.genres.length > 0) {
    dynamicLines.push(`Genres: ${catalogMeta.genres.join(', ')}`);
  }
  if (dynamicLines.length > 0) {
    plainText = `${plainText}\n\n--- Dynamic / Hydrated Content ---\n${dynamicLines.join('\n')}`
      .trim()
      .slice(0, 250_000);
  }

  const wordCount = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0;

  const rawHtmlBytes = Buffer.byteLength(html, 'utf8');
  const rawHtmlTruncated = html.length > 5_000_000;
  const rawHtml = rawHtmlTruncated ? html.slice(0, 5_000_000) : html;

  const pageContent = {
    headings,
    paragraphs,
    wordCount,
    plainText,
    rawHtml,
    rawHtmlTruncated,
    rawHtmlBytes,
    catalogMeta,
  };

  const tables = extractTables($);
  const favicon =
    resolvePublicUrl(
      $('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]')
        .first()
        .attr('href'),
      effectiveBase
    ) || null;

  const rawImages = Array.from(imageMap.values());
  const rawVideos = Array.from(videoMap.values());
  const rawAudio = Array.from(audioMap.values());
  const rawDocuments = Array.from(documentMap.values());
  const rawFonts = Array.from(fontMap.values());
  const rawIcons = Array.from(iconMap.values());

  const images = groupAssetVariants(rawImages, 'image');
  const videos = groupAssetVariants(rawVideos, 'video');
  const audio = groupAssetVariants(rawAudio, 'audio');
  const documents = groupAssetVariants(rawDocuments, 'document');
  const fonts = groupAssetVariants(rawFonts, 'font');
  const icons = groupAssetVariants(rawIcons, 'icon');
  const videoLinks = Array.from(videoLinkMap.values());
  const sourceAssets = Array.from(sourceAssetMap.values());
  const links = Array.from(linkMap.values());

  const totalVariants =
    rawImages.length +
    rawVideos.length +
    rawAudio.length +
    rawDocuments.length +
    rawFonts.length +
    rawIcons.length;

  const formatCatalog = buildFormatCatalog({
    images,
    videos,
    audio,
    documents,
    fonts,
    icons,
    inlineSvgs,
    sourceAssets,
  });

  const parseMs = Math.round((performance.now() - startedAt) * 100) / 100;

  return {
    targetUrl: pageUrl,
    baseUrl: effectiveBase,
    mode: 'html-document',
    telemetry: {
      status: responseMeta.status || 200,
      contentType: responseMeta.contentType || 'text/html',
      byteLength: responseMeta.byteLength ?? Buffer.byteLength(html, 'utf8'),
      fetchMs: responseMeta.fetchMs ?? 0,
      parseMs,
      scannedAt: new Date().toISOString(),
      counts: {
        images: images.length,
        videos: videos.length,
        audio: audio.length,
        documents: documents.length,
        fonts: fonts.length,
        icons: icons.length,
        tables: tables.length,
        jsonLd: jsonLd.length,
        embeddedJson: embeddedJson.length,
        inlineSvgs: inlineSvgs.length,
        embeds: embeds.length,
        videoEmbeds: videoEmbeds.length,
        videoLinks: videoLinks.length,
        episodes: episodes.length,
        relatedTitles: catalogMeta.relatedItems.length,
        sourceAssets: sourceAssets.length,
        links: links.length,
        headings: pageContent.headings.length,
        wordCount: pageContent.wordCount,
        totalVariants,
        totalAssets:
          images.length +
          videos.length +
          audio.length +
          documents.length +
          fonts.length +
          icons.length +
          tables.length +
          inlineSvgs.length,
      },
    },
    metadata: {
      title,
      description,
      canonical,
      favicon,
      lang,
      author,
      keywords,
      robots,
      openGraph,
      twitter,
      allMeta,
      jsonLd,
      embeddedJson,
    },
    pageContent,
    formatCatalog,
    assets: {
      images,
      videos,
      audio,
      documents,
      fonts,
      icons,
      inlineSvgs,
      embeds,
      videoEmbeds,
      videoLinks,
      episodes,
      catalogMeta,
      sourceAssets,
      tables,
      links,
    },
  };
}

/**
 * Merge assets extracted from external public stylesheets into an existing HTML extraction report.
 * @param {object} report
 * @param {Array<{ url: string, cssText: string }>} cssEntries
 */
export function mergeExternalCssIntoReport(report, cssEntries = []) {
  if (!report?.assets || !Array.isArray(cssEntries) || cssEntries.length === 0) {
    return report;
  }

  const seedMap = (groups = [], category) => {
    const map = new Map();
    for (const group of groups) {
      const variants = group.variants?.length ? group.variants : [group];
      for (const v of variants) {
        if (!v?.url) continue;
        addUniqueAsset(map, v.url, { ...v, category });
      }
    }
    return map;
  };

  const imageMap = seedMap(report.assets.images, 'image');
  const fontMap = seedMap(report.assets.fonts, 'font');
  const iconMap = seedMap(report.assets.icons, 'icon');

  for (const entry of cssEntries) {
    if (!entry?.cssText || !entry?.url) continue;
    extractCssAssets(entry.cssText, entry.url, {
      imageMap,
      fontMap,
      iconMap,
      sourceLabel: 'external-css',
    });
  }

  const rawImages = Array.from(imageMap.values());
  const rawFonts = Array.from(fontMap.values());
  const rawIcons = Array.from(iconMap.values());

  report.assets.images = groupAssetVariants(rawImages, 'image');
  report.assets.fonts = groupAssetVariants(rawFonts, 'font');
  report.assets.icons = groupAssetVariants(rawIcons, 'icon');

  report.formatCatalog = buildFormatCatalog({
    images: report.assets.images,
    videos: report.assets.videos,
    audio: report.assets.audio,
    documents: report.assets.documents,
    fonts: report.assets.fonts,
    icons: report.assets.icons,
    inlineSvgs: report.assets.inlineSvgs,
    sourceAssets: report.assets.sourceAssets,
  });

  if (report.telemetry?.counts) {
    const c = report.telemetry.counts;
    c.images = report.assets.images.length;
    c.fonts = report.assets.fonts.length;
    c.icons = report.assets.icons.length;
    c.totalAssets =
      c.images +
      (c.videos || 0) +
      (c.audio || 0) +
      (c.documents || 0) +
      c.fonts +
      c.icons +
      (c.tables || 0) +
      (c.inlineSvgs || 0);
  }

  return report;
}

/**
 * Build an extraction report when the user supplies a direct URL to a media or data file
 * (e.g., an image, video, audio file, JSON, or PDF) rather than an HTML page.
 * @param {string} targetUrl
 * @param {object} responseMeta
 */
export function buildDirectAssetReport(targetUrl, responseMeta = {}) {
  const mime = (responseMeta.contentType || '').split(';')[0].trim().toLowerCase();
  const ext = getUrlExtension(targetUrl);

  const images = [];
  const videos = [];
  const audio = [];
  const documents = [];

  const asset = {
    id: 'direct-1',
    url: targetUrl,
    filename: deriveFilename(targetUrl, 'resource'),
    extension: ext,
    label: 'Direct public resource',
    mimeType: mime,
    width: null,
    height: null,
    duration: '',
    quality: inferQualityTag({ url: targetUrl }),
    declaredSize: '',
    publishedAt: '',
    poster: null,
    isStreamManifest: STREAM_MANIFEST_EXTENSIONS.has(ext),
    note: '',
    sources: ['direct-url'],
  };
  asset.variants = [
    {
      ...asset,
      optionLabel: buildVariantOptionLabel(asset),
    },
  ];
  asset.variantCount = 1;
  asset.availableFormats = ext ? [ext.toUpperCase()] : [];
  asset.availableQualities = asset.quality ? [asset.quality] : [];

  if (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    images.push(asset);
  } else if (mime.startsWith('video/') || VIDEO_EXTENSIONS.has(ext)) {
    videos.push(asset);
  } else if (mime.startsWith('audio/') || AUDIO_EXTENSIONS.has(ext)) {
    audio.push(asset);
  } else {
    documents.push(asset);
  }

  return {
    targetUrl,
    baseUrl: targetUrl,
    mode: 'direct-resource',
    telemetry: {
      status: responseMeta.status || 200,
      contentType: responseMeta.contentType || 'application/octet-stream',
      byteLength: responseMeta.byteLength ?? 0,
      fetchMs: responseMeta.fetchMs ?? 0,
      parseMs: 0,
      scannedAt: new Date().toISOString(),
      counts: {
        images: images.length,
        videos: videos.length,
        audio: audio.length,
        documents: documents.length,
        fonts: 0,
        icons: 0,
        tables: 0,
        jsonLd: 0,
        embeddedJson: 0,
        inlineSvgs: 0,
        embeds: 0,
        videoEmbeds: 0,
        videoLinks: 0,
        episodes: 0,
        relatedTitles: 0,
        sourceAssets: 0,
        links: 0,
        headings: 0,
        wordCount: 0,
        totalAssets: 1,
      },
    },
    metadata: {
      title: asset.filename,
      description: `Direct public ${mime || 'resource'} endpoint`,
      canonical: targetUrl,
      favicon: null,
      lang: '',
      author: '',
      keywords: '',
      robots: '',
      openGraph: {},
      twitter: {},
      allMeta: [],
      jsonLd: [],
      embeddedJson: [],
    },
    pageContent: {
      headings: [],
      paragraphs: [],
      wordCount: 0,
      plainText: '',
    },
    formatCatalog: buildFormatCatalog({ images, videos, audio, documents }),
    assets: {
      images,
      videos,
      audio,
      documents,
      fonts: [],
      icons: [],
      inlineSvgs: [],
      embeds: [],
      videoEmbeds: [],
      videoLinks: [],
      episodes: [],
      catalogMeta: {
        audioLanguages: [],
        subtitles: [],
        cast: [],
        creators: [],
        genres: [],
        contentAdvisory: [],
        relatedItems: [],
      },
      sourceAssets: [],
      tables: [],
      links: [],
    },
  };
}

/**
 * Inspect a public HLS (.m3u8) or DASH (.mpd) manifest text safely.
 * Detects DRM/encryption keys without attempting decryption; for unencrypted
 * public playlists, extracts variants, resolution/quality, bitrate, and duration.
 * @param {string} text
 * @param {string} manifestUrl
 */
export function parseStreamManifest(text, manifestUrl) {
  const lower = text.toLowerCase();
  const isDash =
    getUrlExtension(manifestUrl) === 'mpd' || lower.includes('<mpd');

  if (isDash) {
    const hasDrm = /<contentprotection\b/i.test(text);
    if (hasDrm) {
      return {
        kind: 'dash',
        encrypted: true,
        drmNotice:
          'DRM ContentProtection tags detected in DASH manifest. Encrypted streams cannot be unpacked.',
        duration: '',
        segmentCount: 0,
        variants: [],
      };
    }

    const durMatch = text.match(/mediaPresentationDuration="([^"]+)"/i);
    const { formatted: duration } = parseIsoDuration(durMatch?.[1] || '');
    const variants = [];
    const repRegex = /<Representation\b([^>]+)>/gi;
    let m;
    while ((m = repRegex.exec(text)) !== null) {
      const attrs = m[1];
      const w = attrs.match(/width="(\d+)"/i)?.[1];
      const h = attrs.match(/height="(\d+)"/i)?.[1];
      const bw = attrs.match(/bandwidth="(\d+)"/i)?.[1];
      const codecs = attrs.match(/codecs="([^"]+)"/i)?.[1] || '';
      const resolution = w && h ? `${w}×${h}` : '';
      variants.push({
        url: manifestUrl,
        resolution,
        quality: inferQualityTag({ width: w, height: h }),
        bandwidthKbps: bw ? Math.round(Number(bw) / 1000) : null,
        codecs,
      });
    }

    return {
      kind: 'dash',
      encrypted: false,
      drmNotice: '',
      duration,
      segmentCount: 0,
      variants,
    };
  }

  // HLS (.m3u8)
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const keyLines = lines.filter(
    (l) => l.startsWith('#EXT-X-KEY:') || l.startsWith('#EXT-X-SESSION-KEY:')
  );
  const encrypted = keyLines.some((l) => !/METHOD=NONE\b/i.test(l));

  if (encrypted) {
    return {
      kind: 'hls',
      encrypted: true,
      drmNotice:
        'Encrypted / DRM-protected HLS stream (#EXT-X-KEY) detected. Encrypted streams cannot be unpacked or decrypted.',
      duration: '',
      segmentCount: 0,
      variants: [],
    };
  }

  const variants = [];
  let segmentCount = 0;
  let totalSeconds = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith('#EXTINF:')) {
      segmentCount += 1;
      const dur = parseFloat(line.slice(8).split(',')[0]);
      if (Number.isFinite(dur) && dur > 0) totalSeconds += dur;
    } else if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const attrs = line.slice('#EXT-X-STREAM-INF:'.length);
      const nextUrlLine = lines.slice(i + 1).find((l) => l && !l.startsWith('#'));
      const resolvedUrl = nextUrlLine
        ? resolvePublicUrl(nextUrlLine, manifestUrl)
        : null;
      const resMatch = attrs.match(/RESOLUTION=(\d+)x(\d+)/i);
      const bwMatch = attrs.match(/BANDWIDTH=(\d+)/i);
      const codecsMatch = attrs.match(/CODECS="([^"]+)"/i);
      const w = resMatch?.[1] || null;
      const h = resMatch?.[2] || null;
      if (resolvedUrl) {
        variants.push({
          url: resolvedUrl,
          resolution: w && h ? `${w}×${h}` : '',
          quality: inferQualityTag({ width: w, height: h, url: resolvedUrl }),
          bandwidthKbps: bwMatch ? Math.round(Number(bwMatch[1]) / 1000) : null,
          codecs: codecsMatch?.[1] || '',
        });
      }
    }
  }

  return {
    kind: 'hls',
    encrypted: false,
    drmNotice: '',
    duration: totalSeconds > 0 ? formatDurationSeconds(totalSeconds) : '',
    segmentCount,
    variants,
  };
}
