/**
 * Build a proxy download URL for a publicly accessible asset.
 * @param {string} assetUrl
 * @param {string} [filename]
 * @returns {string}
 */
export function buildDownloadUrl(assetUrl, filename) {
  const params = new URLSearchParams({ url: assetUrl });
  if (filename) params.set('filename', filename);
  return `/api/download?${params.toString()}`;
}

/**
 * Build a safe inline preview URL for raster images, audio, and video.
 * @param {string} assetUrl
 * @returns {string}
 */
export function buildPreviewUrl(assetUrl) {
  const params = new URLSearchParams({ url: assetUrl });
  return `/api/preview?${params.toString()}`;
}

/**
 * Format byte counts into human-readable units.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** idx;
  return `${value >= 100 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

/**
 * Format media duration in seconds into MM:SS or HH:MM:SS.
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatDuration(totalSeconds) {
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
 * Classify media resolution into a crisp quality label.
 * @param {number | null | undefined} width
 * @param {number | null | undefined} height
 * @param {string} [fallback]
 * @returns {string}
 */
export function classifyQuality(width, height, fallback = '') {
  const w = Number(width);
  const h = Number(height);
  if (Number.isFinite(h) && h > 0) {
    const dims = Number.isFinite(w) && w > 0 ? `${w}×${h}` : `${h}px`;
    if (h >= 2160 || w >= 3840) return `4K UHD (${dims})`;
    if (h >= 1440 || w >= 2560) return `1440p (${dims})`;
    if (h >= 1080 || w >= 1920) return `1080p HD (${dims})`;
    if (h >= 720 || w >= 1280) return `720p HD (${dims})`;
    if (h >= 480) return `480p SD (${dims})`;
    return dims;
  }
  return fallback || '';
}

/**
 * Trigger a client-side file download from a string payload.
 * @param {string} content
 * @param {string} filename
 * @param {string} mimeType
 */
export function downloadTextFile(content, filename, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Escape a CSV cell according to RFC 4180.
 * @param {unknown} val
 * @returns {string}
 */
function csvCell(val) {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Convert an array of asset items into a CSV string.
 * @param {object} report
 * @returns {string}
 */
export function reportToCsv(report) {
  const header = ['category', 'filename', 'extension', 'mimeType', 'label', 'sources', 'url'];
  const rows = [header.join(',')];

  const pushGroup = (category, items = []) => {
    for (const item of items) {
      rows.push(
        [
          csvCell(category),
          csvCell(item.filename),
          csvCell(item.extension),
          csvCell(item.mimeType),
          csvCell(item.label),
          csvCell((item.sources || []).join('; ')),
          csvCell(item.url),
        ].join(',')
      );
    }
  };

  pushGroup('image', report.assets?.images);
  pushGroup('video', report.assets?.videos);
  pushGroup('audio', report.assets?.audio);
  pushGroup('document', report.assets?.documents);
  pushGroup('font', report.assets?.fonts);
  pushGroup('icon', report.assets?.icons);
  pushGroup('source', report.assets?.sourceAssets);

  for (const ep of report.assets?.episodes || []) {
    rows.push(
      [
        csvCell('episode'),
        csvCell(ep.title),
        csvCell(ep.isPublicStream ? 'mp4' : 'metadata'),
        csvCell(ep.isPublicStream ? 'video/mp4' : 'text/plain'),
        csvCell(`${ep.seasonTitle}${ep.episodeNumber ? ` E${ep.episodeNumber}` : ''}${ep.duration ? ` (${ep.duration})` : ''}`),
        csvCell(ep.availabilityNote || ep.source),
        csvCell(ep.streamUrl || ep.posterUrl || ep.pageUrl || ''),
      ].join(',')
    );
  }

  return rows.join('\n');
}

/**
 * Convert an extracted HTML table into CSV text.
 * @param {{ headers: string[], rows: string[][] }} table
 * @returns {string}
 */
export function tableToCsv(table) {
  const lines = [];
  if (table.headers?.length) {
    lines.push(table.headers.map(csvCell).join(','));
  }
  for (const row of table.rows || []) {
    lines.push(row.map(csvCell).join(','));
  }
  return lines.join('\n');
}
