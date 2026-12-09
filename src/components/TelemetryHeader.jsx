import { Download, FileJson, Radar, ShieldCheck } from 'lucide-react';

/**
 * Tier 2 Floating Aerospace HUD Telemetry Dock.
 */
export default function TelemetryHeader({
  statusMode = 'idle',
  report,
  onExportJson,
  onExportCsv,
}) {
  const statusMap = {
    idle: {
      label: 'SYSTEM READY',
      color: '#00FF88',
      pillClass: 'border-[#00FF88]/30 bg-[#00FF88]/10 text-[#00FF88]',
    },
    scanning: {
      label: 'SCANNING TARGET',
      color: '#00F0FF',
      pillClass: 'border-[#00F0FF]/30 bg-[#00F0FF]/10 text-[#00F0FF]',
    },
    restricted: {
      label: 'ACCESS RESTRICTED',
      color: '#FFB800',
      pillClass: 'border-[#FFB800]/30 bg-[#FFB800]/10 text-[#FFB800]',
    },
    error: {
      label: 'TELEMETRY FAULT',
      color: '#FFB800',
      pillClass: 'border-[#FFB800]/30 bg-[#FFB800]/10 text-[#FFB800]',
    },
  };

  const badge = statusMap[statusMode] || statusMap.idle;

  return (
    <header className="sticky top-3 z-30 mx-auto w-full max-w-7xl px-4 sm:px-6">
      <div className="glass-header flex flex-wrap items-center justify-between gap-3 rounded-[24px] px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="glass-subsurface flex h-10 w-10 items-center justify-center rounded-2xl text-[#00F0FF]">
            <Radar className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold tracking-[0.22em] text-white uppercase">
                AETHER // INSPECTOR
              </span>
              <span className="hidden rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] tracking-widest text-slate-300 uppercase sm:inline-flex">
                MIT OPEN SOURCE
              </span>
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] tracking-widest text-slate-400 uppercase">
              <ShieldCheck className="h-3 w-3 text-[#00FF88]" />
              Public HTML &amp; Media Only • No Auth/DRM Bypass
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-medium tracking-widest uppercase ${badge.pillClass}`}
          >
            <span className="relative flex h-2 w-2">
              <span
                className="beacon-ring absolute inline-flex h-full w-full rounded-full"
                style={{ backgroundColor: badge.color }}
              />
              <span
                className="relative inline-flex h-2 w-2 rounded-full"
                style={{ backgroundColor: badge.color }}
              />
            </span>
            {badge.label}
          </div>

          {report && (
            <>
              <button
                type="button"
                onClick={onExportJson}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 font-mono text-[10px] font-medium tracking-widest text-slate-200 uppercase transition-transform duration-150 hover:border-[#00F0FF]/40 hover:text-[#00F0FF] active:scale-95"
              >
                <FileJson className="h-3.5 w-3.5" />
                JSON
              </button>
              <button
                type="button"
                onClick={onExportCsv}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#00F0FF]/35 bg-[#00F0FF]/12 px-3.5 py-1.5 font-mono text-[10px] font-medium tracking-widest text-[#00F0FF] uppercase transition-transform duration-150 hover:bg-[#00F0FF]/20 active:scale-95"
              >
                <Download className="h-3.5 w-3.5" />
                CSV Manifest
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
