import {
  Download,
  ExternalLink,
  FileCode2,
  Monitor,
  X,
} from 'lucide-react';
import SpatialGlassCard from './SpatialGlassCard.jsx';
import { buildDownloadUrl } from '../utils/exportUtils.js';

/**
 * Embedded Live Screen viewport allowing users to view a URL inside the frontend
 * alongside direct download, external browser tab, and local HTML import actions.
 */
export default function LiveScreenPanel({
  targetUrl,
  onClose,
  onOpenImportHtml,
}) {
  if (!targetUrl) return null;

  return (
    <SpatialGlassCard
      className="p-4 sm:p-5"
      accentColor="rgba(0, 240, 255, 0.16)"
      radiusClass="rounded-[24px]"
      interactive={false}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="glass-subsurface flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#00F0FF]">
            <Monitor className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="font-mono text-[10px] tracking-widest text-[#00F0FF] uppercase">
              LIVE FRONTEND SCREEN VIEWPORT
            </div>
            <div className="truncate font-mono text-xs text-slate-300">
              {targetUrl}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={buildDownloadUrl(targetUrl)}
            download
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/12 px-3 py-1.5 font-mono text-[10px] font-medium tracking-wider text-[#00FF88] uppercase transition-transform duration-150 hover:bg-[#00FF88]/22 active:scale-95"
          >
            <Download className="h-3.5 w-3.5" />
            Direct Save URL
          </a>
          <a
            href={targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-3 py-1.5 font-mono text-[10px] font-medium tracking-wider text-[#00F0FF] uppercase transition-transform duration-150 hover:bg-[#00F0FF]/22 active:scale-95"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open Browser Tab
          </a>
          <button
            type="button"
            onClick={onOpenImportHtml}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-3 py-1.5 font-mono text-[10px] font-medium tracking-wider text-violet-200 uppercase transition-transform duration-150 hover:bg-[#8B5CF6]/25 active:scale-95"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Import HTML
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close live screen viewport"
            className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:border-white/30 hover:text-white active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="glass-subsurface overflow-hidden rounded-2xl">
        <iframe
          key={targetUrl}
          src={targetUrl}
          title="Live URL Screen"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          className="h-[520px] w-full bg-[#060810]"
        />
      </div>

      <p className="mt-2.5 font-mono text-[11px] text-slate-400">
        Note: Websites with <span className="text-slate-200">X-Frame-Options</span> or{' '}
        <span className="text-slate-200">CSP frame-ancestors</span> restrictions may appear
        blank in an embedded frame. Use <span className="text-[#00F0FF]">Open Browser Tab</span>{' '}
        to view directly, or save the page (<span className="text-slate-200">Ctrl+S</span>) and
        load it via <span className="text-violet-300">Import HTML</span> to extract all assets.
      </p>
    </SpatialGlassCard>
  );
}
