import {
  AudioLines,
  Database,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
} from 'lucide-react';
import SpatialGlassCard from './SpatialGlassCard.jsx';
import { formatBytes } from '../utils/exportUtils.js';

/**
 * Aerospace Bento Grid showing page identity, fetch telemetry, and asset counts.
 */
export default function BentoTelemetryGrid({ report }) {
  const { telemetry, metadata, targetUrl, mode } = report;
  const { counts } = telemetry;

  const kpis = [
    {
      key: 'images',
      label: 'IMAGES',
      value: counts.images,
      color: '#00F0FF',
      glow: 'rgba(0, 240, 255, 0.16)',
      icon: ImageIcon,
    },
    {
      key: 'videos',
      label: 'VIDEOS & EPISODES',
      value: counts.videos + (counts.videoEmbeds || 0) + (counts.episodes || 0),
      color: '#8B5CF6',
      glow: 'rgba(139, 92, 246, 0.18)',
      icon: Film,
    },
    {
      key: 'audio',
      label: 'AUDIO',
      value: counts.audio,
      color: '#00FF88',
      glow: 'rgba(0, 255, 136, 0.16)',
      icon: AudioLines,
    },
    {
      key: 'data',
      label: 'ICONS, FONTS & DATA',
      value:
        counts.documents +
        counts.tables +
        counts.jsonLd +
        (counts.fonts || 0) +
        (counts.icons || 0),
      color: '#FFB800',
      glow: 'rgba(255, 184, 0, 0.16)',
      icon: Database,
    },
  ];

  const totalBar = Math.max(
    1,
    counts.images + counts.videos + counts.audio + counts.documents + counts.tables
  );

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Primary Page Identity & Telemetry Card */}
      <SpatialGlassCard className="p-5 lg:col-span-7" accentColor="rgba(0, 240, 255, 0.14)">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 font-mono text-[10px] tracking-widest text-[#00F0FF] uppercase">
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span>TARGET SOURCE TELEMETRY</span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                {mode === 'direct-resource'
                  ? 'DIRECT RESOURCE'
                  : mode === 'imported-html'
                    ? 'IMPORTED HTML'
                    : 'HTML DOCUMENT'}
              </span>
            </div>
            <h2 className="mt-2 truncate text-lg font-semibold text-white sm:text-xl">
              {metadata.title || 'Untitled Public Page'}
            </h2>
            <a
              href={targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex max-w-full items-center gap-1.5 truncate font-mono text-xs text-slate-400 transition-colors hover:text-[#00F0FF]"
            >
              <span className="truncate">{targetUrl}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          </div>

          <div className="glass-subsurface rounded-2xl px-3 py-2 text-right font-mono">
            <div className="text-[10px] tracking-widest text-slate-400 uppercase">
              HTTP STATUS
            </div>
            <div className="mt-0.5 text-sm font-semibold text-[#00FF88]">
              {telemetry.status} OK
            </div>
          </div>
        </div>

        {metadata.description && (
          <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-slate-300">
            {metadata.description}
          </p>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="glass-subsurface rounded-2xl px-3 py-2">
            <div className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">
              FETCH LATENCY
            </div>
            <div className="mt-0.5 font-mono text-sm font-medium text-white">
              {telemetry.fetchMs} ms
            </div>
          </div>
          <div className="glass-subsurface rounded-2xl px-3 py-2">
            <div className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">
              PARSE TIME
            </div>
            <div className="mt-0.5 font-mono text-sm font-medium text-white">
              {telemetry.parseMs} ms
            </div>
          </div>
          <div className="glass-subsurface rounded-2xl px-3 py-2">
            <div className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">
              SOURCE SIZE
            </div>
            <div className="mt-0.5 font-mono text-sm font-medium text-white">
              {formatBytes(telemetry.byteLength)}
            </div>
          </div>
          <div className="glass-subsurface rounded-2xl px-3 py-2">
            <div className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">
              ROBOTS META
            </div>
            <div className="mt-0.5 truncate font-mono text-xs font-medium text-slate-200">
              {metadata.robots || 'unspecified'}
            </div>
          </div>
        </div>

        {/* SVG Asset Distribution Bar */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] tracking-widest text-slate-400 uppercase">
            <span>ASSET SPECTRUM</span>
            <span>{counts.totalAssets} EXTRACTED ITEMS</span>
          </div>
          <div className="glass-subsurface flex h-2.5 w-full overflow-hidden rounded-full p-0.5">
            <div
              style={{
                width: `${(counts.images / totalBar) * 100}%`,
                backgroundColor: '#00F0FF',
              }}
              className="h-full rounded-l-full"
              title={`Images: ${counts.images}`}
            />
            <div
              style={{
                width: `${(counts.videos / totalBar) * 100}%`,
                backgroundColor: '#8B5CF6',
              }}
              className="h-full"
              title={`Videos: ${counts.videos}`}
            />
            <div
              style={{
                width: `${(counts.audio / totalBar) * 100}%`,
                backgroundColor: '#00FF88',
              }}
              className="h-full"
              title={`Audio: ${counts.audio}`}
            />
            <div
              style={{
                width: `${((counts.documents + counts.tables) / totalBar) * 100}%`,
                backgroundColor: '#FFB800',
              }}
              className="h-full rounded-r-full"
              title={`Documents & Tables: ${counts.documents + counts.tables}`}
            />
          </div>
        </div>
      </SpatialGlassCard>

      {/* Compact KPI Telemetry Bento Cards */}
      <div className="grid grid-cols-2 gap-4 lg:col-span-5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <SpatialGlassCard
              key={kpi.key}
              className="flex flex-col justify-between p-4"
              accentColor={kpi.glow}
              radiusClass="rounded-[24px]"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">
                  {kpi.label}
                </span>
                <div
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5"
                  style={{ color: kpi.color }}
                >
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-4 flex items-baseline justify-between">
                <span className="font-mono text-3xl font-semibold tracking-tight text-white">
                  {kpi.value}
                </span>
                <svg
                  width="56"
                  height="22"
                  viewBox="0 0 56 22"
                  className="opacity-80"
                  aria-hidden="true"
                >
                  <polyline
                    fill="none"
                    stroke={kpi.color}
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={
                      kpi.value > 0
                        ? '2,18 14,14 24,16 36,7 46,10 54,3'
                        : '2,18 18,18 36,18 54,18'
                    }
                  />
                </svg>
              </div>
            </SpatialGlassCard>
          );
        })}
      </div>
    </section>
  );
}
