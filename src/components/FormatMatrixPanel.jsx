import { useState } from 'react';
import { Download, FileJson, Layers, ListChecks } from 'lucide-react';
import SpatialGlassCard from './SpatialGlassCard.jsx';
import { buildDownloadUrl, downloadTextFile } from '../utils/exportUtils.js';

/**
 * VisionOS Spatial Glass Format Matrix showing all detected file types grouped into
 * Source/Design/Data chips (Amber) and Web Media chips (Emerald), with one-click
 * filtering and batch download actions.
 */
export default function FormatMatrixPanel({
  report,
  formatFilter,
  onSelectFormat,
  onExportJson,
  onExportCsv,
}) {
  const [batchStatus, setBatchStatus] = useState('');
  const catalog = report?.formatCatalog || [];

  if (catalog.length === 0) return null;

  const sourceFormats = catalog.filter((f) => f.tier === 'source');
  const mediaFormats = catalog.filter((f) => f.tier !== 'source');

  const triggerBatchDownload = async (items, label) => {
    if (!items || items.length === 0) return;
    const downloadable = items.slice(0, 25);
    setBatchStatus(`Starting ${downloadable.length} ${label} downloads...`);

    for (let i = 0; i < downloadable.length; i += 1) {
      const entry = downloadable[i];
      setBatchStatus(`Downloading ${i + 1}/${downloadable.length} (${entry.filename})...`);
      if (entry.markup) {
        downloadTextFile(entry.markup, entry.filename, 'image/svg+xml;charset=utf-8');
      } else if (entry.url) {
        const a = document.createElement('a');
        a.href = buildDownloadUrl(entry.url, entry.filename);
        a.download = entry.filename || '';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      await new Promise((r) => setTimeout(r, 280));
    }

    setBatchStatus(
      items.length > 25
        ? `Triggered first 25 of ${items.length} ${label} files (use Export URL List for all ${items.length}).`
        : `Completed ${downloadable.length} ${label} download triggers.`
    );
    setTimeout(() => setBatchStatus(''), 4500);
  };

  const selectedBucket =
    formatFilter !== 'ALL'
      ? catalog.find((f) => f.format === formatFilter)
      : null;

  const allDownloadableItems = catalog.flatMap((b) => b.items || []);

  const handleExportUrlList = () => {
    const lines = allDownloadableItems
      .filter((i) => i.url)
      .map((i) => i.url)
      .join('\n');
    downloadTextFile(lines, 'aether-download-urls.txt', 'text/plain;charset=utf-8');
  };

  return (
    <SpatialGlassCard
      className="p-5"
      accentColor="rgba(255, 184, 0, 0.14)"
      radiusClass="rounded-[24px]"
      interactive={false}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.2em] text-slate-300 uppercase">
          <Layers className="h-3.5 w-3.5 text-[#00F0FF]" />
          <span>DETECTED FILE FORMATS &amp; BATCH DOWNLOAD</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedBucket ? (
            <button
              type="button"
              onClick={() =>
                triggerBatchDownload(selectedBucket.items, selectedBucket.format)
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#00F0FF]/45 bg-[#00F0FF]/15 px-3 py-1.5 font-mono text-[10px] font-semibold tracking-wider text-[#00F0FF] uppercase active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
              Download All {selectedBucket.format} ({selectedBucket.count})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => triggerBatchDownload(allDownloadableItems, 'asset')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/12 px-3 py-1.5 font-mono text-[10px] font-semibold tracking-wider text-[#00FF88] uppercase active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
              Download All ({Math.min(25, allDownloadableItems.length)}/{allDownloadableItems.length})
            </button>
          )}

          <button
            type="button"
            onClick={handleExportUrlList}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-wider text-slate-200 uppercase hover:border-white/30 active:scale-95"
          >
            <ListChecks className="h-3.5 w-3.5" />
            URLs TXT
          </button>

          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-wider text-slate-200 uppercase hover:border-white/30 active:scale-95"
          >
            <FileJson className="h-3.5 w-3.5" />
            Full JSON
          </button>

          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-wider text-slate-200 uppercase hover:border-white/30 active:scale-95"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Amber Row: Vector / Project / Document / Source Formats */}
      {sourceFormats.length > 0 && (
        <div className="mb-3">
          <div className="mb-1.5 font-mono text-[10px] tracking-widest text-[#FFB800] uppercase">
            SOURCE, VECTOR &amp; DOCUMENT FORMATS
          </div>
          <div className="flex flex-wrap gap-2">
            {sourceFormats.map((bucket) => {
              const active = formatFilter === bucket.format;
              return (
                <button
                  key={bucket.format}
                  type="button"
                  onClick={() =>
                    onSelectFormat(active ? 'ALL' : bucket.format)
                  }
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-xs font-semibold tracking-wider uppercase transition-transform duration-150 active:scale-95 ${
                    active
                      ? 'border-[#00F0FF] bg-[#00F0FF]/20 text-white'
                      : 'border-[#FFB800]/45 bg-[#FFB800]/15 text-[#FFB800] hover:bg-[#FFB800]/25'
                  }`}
                >
                  <span>{bucket.format}</span>
                  <span className="rounded-md bg-black/35 px-1.5 py-0.5 text-[10px] text-white">
                    {bucket.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Emerald Row: Web Media Formats (GIF, MP4, PNG, WEBP, MP3, etc.) */}
      {mediaFormats.length > 0 && (
        <div className={sourceFormats.length > 0 ? 'border-t border-white/10 pt-3' : ''}>
          <div className="mb-1.5 font-mono text-[10px] tracking-widest text-[#00FF88] uppercase">
            WEB MEDIA FORMATS (IMAGE / VIDEO / AUDIO)
          </div>
          <div className="flex flex-wrap gap-2">
            {mediaFormats.map((bucket) => {
              const active = formatFilter === bucket.format;
              return (
                <button
                  key={bucket.format}
                  type="button"
                  onClick={() =>
                    onSelectFormat(active ? 'ALL' : bucket.format)
                  }
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-xs font-semibold tracking-wider uppercase transition-transform duration-150 active:scale-95 ${
                    active
                      ? 'border-[#00F0FF] bg-[#00F0FF]/20 text-white'
                      : 'border-[#00FF88]/45 bg-[#00FF88]/15 text-[#00FF88] hover:bg-[#00FF88]/25'
                  }`}
                >
                  <span>{bucket.format}</span>
                  <span className="rounded-md bg-black/35 px-1.5 py-0.5 text-[10px] text-white">
                    {bucket.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {batchStatus && (
        <div className="mt-3 rounded-xl border border-[#00F0FF]/30 bg-[#00F0FF]/10 px-3 py-2 font-mono text-[11px] text-[#00F0FF]">
          {batchStatus}
        </div>
      )}
    </SpatialGlassCard>
  );
}
