import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Film,
  History,
  Image as ImageIcon,
  Layers,
  Monitor,
  Search,
  Sparkles,
  Trash2,
  Type,
} from 'lucide-react';
import TelemetryHeader from './components/TelemetryHeader.jsx';
import SpatialGlassCard from './components/SpatialGlassCard.jsx';
import BentoTelemetryGrid from './components/BentoTelemetryGrid.jsx';
import LiveScreenPanel from './components/LiveScreenPanel.jsx';
import ImportHtmlPanel from './components/ImportHtmlPanel.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import FormatMatrixPanel from './components/FormatMatrixPanel.jsx';
import {
  AudioAssetCard,
  DataAndTablesSection,
  EpisodesAndCatalogSection,
  IconsAndFontsSection,
  ImageAssetCard,
  PageContentSection,
  VideoAssetCard,
  VideoEmbedCard,
  VideoLinkCard,
} from './components/AssetCards.jsx';
import {
  buildDownloadUrl,
  downloadTextFile,
  reportToCsv,
} from './utils/exportUtils.js';

const PRESET_URLS = [
  { label: 'example.com', url: 'https://example.com' },
  {
    label: 'Wikipedia (.org)',
    url: 'https://en.wikipedia.org/wiki/Voyager_program',
  },
  {
    label: 'Archive.org Video',
    url: 'https://archive.org/details/BigBuckBunny_124',
  },
  { label: 'httpbin HTML', url: 'https://httpbin.org/html' },
];

const SESSIONS_STORAGE_KEY = 'aether_sessions_v1';

export default function App() {
  const [urlInput, setUrlInput] = useState('https://example.com');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(null);
  const [probeMap, setProbeMap] = useState({});
  const [errorInfo, setErrorInfo] = useState(null);
  const [activeTab, setActiveTab] = useState('all');
  const [filterQuery, setFilterQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState('ALL');
  const [qualityFilter, setQualityFilter] = useState('ALL');
  const [showLiveScreen, setShowLiveScreen] = useState(false);
  const [showImportHtml, setShowImportHtml] = useState(false);
  const [sessions, setSessions] = useState(() => {
    try {
      const saved = localStorage.getItem(SESSIONS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        SESSIONS_STORAGE_KEY,
        JSON.stringify(sessions.slice(0, 10))
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [sessions]);

  const recordSession = (newReport) => {
    if (!newReport?.targetUrl) return;
    // Keep session cache lightweight for localStorage while retaining all media/tables/metadata
    const compactReport = {
      ...newReport,
      metadata: {
        ...newReport.metadata,
        embeddedJson: [],
      },
      pageContent: newReport.pageContent
        ? {
          ...newReport.pageContent,
          plainText: (newReport.pageContent.plainText || '').slice(0, 25000),
          rawHtml: undefined,
        }
        : undefined,
    };
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      url: newReport.targetUrl,
      title: String(newReport.metadata?.title || newReport.targetUrl),
      scannedAt: newReport.telemetry?.scannedAt || new Date().toISOString(),
      totalAssets: newReport.telemetry?.counts?.totalAssets ?? 0,
      report: compactReport,
    };
    setSessions((prev) =>
      [entry, ...prev.filter((s) => s.url !== newReport.targetUrl)].slice(0, 8)
    );
  };

  const normalizedUrl = useMemo(() => {
    const raw = urlInput.trim();
    if (!raw) return '';
    const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(raw)
      ? raw
      : `https://${raw}`;
    try {
      const parsed = new URL(withScheme);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
      return '';
    } catch {
      return '';
    }
  }, [urlInput]);

  const statusMode = loading
    ? 'scanning'
    : errorInfo
      ? errorInfo.code === 'RESTRICTED_CONTENT' ||
        errorInfo.code === 'CHALLENGE_GATED'
        ? 'restricted'
        : 'error'
      : 'idle';

  const probeAssetSizes = async (extractedReport) => {
    const assets = extractedReport?.assets || {};
    const collectUrls = (list = []) =>
      list.flatMap((item) =>
        item.variants?.length
          ? item.variants.map((v) => v.url)
          : [item.url]
      );
    const urls = [
      ...collectUrls(assets.videos),
      ...collectUrls(assets.audio),
      ...collectUrls(assets.documents),
      ...collectUrls(assets.fonts),
      ...collectUrls(assets.icons),
      ...collectUrls(assets.images),
      ...collectUrls(assets.sourceAssets),
      ...(assets.episodes || []).flatMap((ep) => [ep.streamUrl, ep.posterUrl]),
    ].filter((u) => Boolean(u) && !String(u).startsWith('data:'));

    const unique = Array.from(new Set(urls));
    for (let i = 0; i < unique.length; i += 40) {
      const batch = unique.slice(i, i + 40);
      try {
        const res = await fetch('/api/probe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urls: batch }),
        });
        if (!res.ok) continue;
        const data = await res.json();
        if (data?.results) {
          setProbeMap((prev) => ({ ...prev, ...data.results }));
        }
      } catch {
        // Ignore non-fatal metadata probe errors
      }
    }
  };

  const runInspection = async (target) => {
    const trimmed = (target ?? urlInput).trim();
    if (!trimmed) return;
    setLoading(true);
    setErrorInfo(null);
    setProbeMap({});

    try {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReport(null);
        setErrorInfo(
          data?.error || {
            code: 'FETCH_ERROR',
            message: 'Unable to inspect the target URL.',
          }
        );
        return;
      }
      setReport(data);
      recordSession(data);
      setActiveTab('all');
      setFilterQuery('');
      setFormatFilter('ALL');
      setQualityFilter('ALL');
      probeAssetSizes(data);
    } catch {
      setReport(null);
      setErrorInfo({
        code: 'NETWORK_ERROR',
        message: 'Could not reach the local extraction API server.',
      });
    } finally {
      setLoading(false);
    }
  };

  const runLocalHtmlExtraction = async (html, baseUrl) => {
    setLoading(true);
    setErrorInfo(null);
    setProbeMap({});

    try {
      const res = await fetch('/api/extract-html', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html, baseUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorInfo(
          data?.error || {
            code: 'HTML_PARSE_ERROR',
            message: 'Unable to parse the supplied HTML source.',
          }
        );
        return;
      }
      setReport(data);
      recordSession(data);
      setShowImportHtml(false);
      setActiveTab('all');
      setFilterQuery('');
      setFormatFilter('ALL');
      setQualityFilter('ALL');
      probeAssetSizes(data);
    } catch {
      setErrorInfo({
        code: 'NETWORK_ERROR',
        message: 'Could not reach the local extraction API server.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    runInspection(urlInput);
  };

  const availableFilters = useMemo(() => {
    if (!report?.assets) return { formats: [], qualities: [] };
    const formats = new Set();
    const qualities = new Set();
    const scan = (list = []) => {
      for (const item of list) {
        const variants = item.variants?.length ? item.variants : [item];
        for (const v of variants) {
          if (v.extension) formats.add(v.extension.toUpperCase());
          if (v.quality) qualities.add(v.quality);
        }
      }
    };
    scan(report.assets.images);
    scan(report.assets.videos);
    scan(report.assets.audio);
    scan(report.assets.documents);
    scan(report.assets.fonts);
    scan(report.assets.icons);
    return {
      formats: Array.from(formats).sort(),
      qualities: Array.from(qualities),
    };
  }, [report]);

  const filteredAssets = useMemo(() => {
    if (!report?.assets) return null;
    const q = filterQuery.trim().toLowerCase();
    const matches = (item) => {
      const variants = item.variants?.length ? item.variants : [item];
      const matchesQuery =
        !q ||
        String(item.filename || '').toLowerCase().includes(q) ||
        String(item.label || '').toLowerCase().includes(q) ||
        String(item.url || '').toLowerCase().includes(q) ||
        variants.some((v) => String(v.url || '').toLowerCase().includes(q));
      const matchesFormat =
        formatFilter === 'ALL' ||
        variants.some(
          (v) => (v.extension || '').toUpperCase() === formatFilter
        );
      const matchesQuality =
        qualityFilter === 'ALL' ||
        variants.some((v) => v.quality === qualityFilter);
      return matchesQuery && matchesFormat && matchesQuality;
    };

    return {
      images: (report.assets.images || []).filter(matches),
      videos: (report.assets.videos || []).filter(matches),
      videoEmbeds: (report.assets.videoEmbeds || []).filter((emb) => {
        if (formatFilter !== 'ALL' || qualityFilter !== 'ALL') return false;
        return (
          !q ||
          String(emb.title || '').toLowerCase().includes(q) ||
          String(emb.url || '').toLowerCase().includes(q)
        );
      }),
      videoLinks: (report.assets.videoLinks || []).filter((vl) => {
        if (formatFilter !== 'ALL' || qualityFilter !== 'ALL') return false;
        return (
          !q ||
          String(vl.title || '').toLowerCase().includes(q) ||
          String(vl.url || '').toLowerCase().includes(q)
        );
      }),
      episodes: (report.assets.episodes || []).filter((ep) => {
        if (formatFilter !== 'ALL' && formatFilter !== 'JPG' && formatFilter !== 'MP4') {
          return false;
        }
        return (
          !q ||
          String(ep.title || '').toLowerCase().includes(q) ||
          String(ep.seasonTitle || '').toLowerCase().includes(q) ||
          String(ep.synopsis || '').toLowerCase().includes(q)
        );
      }),
      fonts: (report.assets.fonts || []).filter(matches),
      icons: (report.assets.icons || []).filter(matches),
      audio: (report.assets.audio || []).filter(matches),
    };
  }, [report, filterQuery, formatFilter, qualityFilter]);

  const handleExportJson = () => {
    if (!report) return;
    downloadTextFile(
      JSON.stringify(report, null, 2),
      'aether-extraction-report.json',
      'application/json'
    );
  };

  const handleExportCsv = () => {
    if (!report) return;
    downloadTextFile(
      reportToCsv(report),
      'aether-assets-manifest.csv',
      'text/csv;charset=utf-8'
    );
  };

  const tabs = report
    ? [
      {
        id: 'all',
        label: 'All Media & Data',
        count: report.telemetry.counts.totalAssets,
        icon: Layers,
      },
      {
        id: 'content',
        label: 'Page Text',
        count: report.pageContent?.wordCount ?? 0,
        icon: FileText,
      },
      {
        id: 'images',
        label: 'Images',
        count: filteredAssets?.images.length ?? 0,
        icon: ImageIcon,
      },
      {
        id: 'videos',
        label: 'Videos',
        count:
          (filteredAssets?.videos.length ?? 0) +
          (filteredAssets?.videoEmbeds.length ?? 0) +
          (filteredAssets?.videoLinks.length ?? 0) +
          (filteredAssets?.episodes.length ?? 0),
        icon: Film,
      },
      {
        id: 'audio',
        label: 'Audio',
        count: filteredAssets?.audio.length ?? 0,
        icon: AudioLines,
      },
      {
        id: 'icons-fonts',
        label: 'Icons & Fonts',
        count:
          (filteredAssets?.icons.length ?? 0) +
          (filteredAssets?.fonts.length ?? 0) +
          (report.assets.inlineSvgs?.length ?? 0),
        icon: Type,
      },
      {
        id: 'data',
        label: 'Data & Source',
        count:
          report.telemetry.counts.documents +
          report.telemetry.counts.tables +
          report.telemetry.counts.jsonLd,
        icon: Database,
      },
    ]
    : [];

  return (
    <div className="void-canvas relative min-h-screen text-slate-100">
      <div
        aria-hidden="true"
        className="noise-overlay pointer-events-none fixed inset-0 z-0"
      />

      <div className="relative z-10 pb-16">
        <TelemetryHeader
          statusMode={statusMode}
          report={report}
          onExportJson={handleExportJson}
          onExportCsv={handleExportCsv}
        />

        <main className="mx-auto mt-6 w-full max-w-7xl space-y-6 px-4 sm:px-6">
          {/* Command Dock */}
          <SpatialGlassCard
            className="p-5 sm:p-6"
            accentColor="rgba(0, 240, 255, 0.14)"
            radiusClass="rounded-[28px]"
            interactive={false}
          >
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] tracking-[0.22em] text-[#00F0FF] uppercase">
                    PUBLIC SOURCE ACQUISITION CONSOLE
                  </span>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-white sm:text-2xl">
                    Inspect &amp; Download Public Web Media, Audio &amp; Data
                  </h1>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {PRESET_URLS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => {
                        setUrlInput(preset.url);
                        runInspection(preset.url);
                      }}
                      className="cursor-pointer rounded-full border border-white/12 bg-white/5 px-3 py-1 font-mono text-[10px] tracking-wider text-slate-300 transition-colors hover:border-[#00F0FF]/40 hover:text-[#00F0FF]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
                <div className="glass-subsurface relative flex flex-1 items-center rounded-2xl px-4 py-3 focus-within:border-[#00F0FF]/50">
                  <Search className="mr-3 h-4 w-4 shrink-0 text-[#00F0FF]" />
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://any-public-site.org/page (supports any public TLD)"
                    aria-label="Target public URL"
                    className="w-full bg-transparent font-mono text-sm text-white placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-[#00F0FF]/50 bg-[#00F0FF]/15 px-6 py-3 font-mono text-xs font-semibold tracking-[0.18em] text-[#00F0FF] uppercase transition-transform duration-150 hover:bg-[#00F0FF]/25 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {loading ? 'SCANNING...' : 'SCAN SOURCE'}
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!normalizedUrl}
                  onClick={() => setShowLiveScreen((v) => !v)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 font-mono text-[11px] tracking-wider uppercase transition-transform duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${showLiveScreen
                      ? 'border-[#00F0FF]/50 bg-[#00F0FF]/18 text-[#00F0FF]'
                      : 'border-white/15 bg-white/5 text-slate-200 hover:border-[#00F0FF]/40 hover:text-[#00F0FF]'
                    }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  {showLiveScreen ? 'Hide Live Screen' : 'Open Live Screen'}
                </button>

                {normalizedUrl && (
                  <>
                    <a
                      href={buildDownloadUrl(normalizedUrl)}
                      download
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/12 px-3.5 py-2 font-mono text-[11px] tracking-wider text-[#00FF88] uppercase transition-transform duration-150 hover:bg-[#00FF88]/22 active:scale-95"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Direct Save URL
                    </a>
                    <a
                      href={normalizedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 font-mono text-[11px] tracking-wider text-slate-200 uppercase transition-transform duration-150 hover:border-white/30 hover:text-white active:scale-95"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open in Browser Tab
                    </a>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setShowImportHtml((v) => !v)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 font-mono text-[11px] tracking-wider uppercase transition-transform duration-150 active:scale-95 ${showImportHtml
                      ? 'border-[#8B5CF6]/55 bg-[#8B5CF6]/20 text-violet-200'
                      : 'border-[#8B5CF6]/35 bg-[#8B5CF6]/10 text-violet-200 hover:bg-[#8B5CF6]/20'
                    }`}
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  {showImportHtml ? 'Hide Import HTML' : 'Import Saved HTML'}
                </button>
              </div>
            </div>
          </SpatialGlassCard>

          {/* Session-to-Session Modules Bar */}
          {sessions.length > 0 && (
            <SpatialGlassCard
              className="p-4"
              accentColor="rgba(0, 255, 136, 0.12)"
              radiusClass="rounded-[24px]"
              interactive={false}
            >
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-mono text-[10px] tracking-widest text-[#00FF88] uppercase">
                  <History className="h-3.5 w-3.5" />
                  SESSION-TO-SESSION MODULES ({sessions.length})
                </span>
                <button
                  type="button"
                  onClick={() => setSessions([])}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[10px] text-slate-400 uppercase hover:text-white"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear All
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {sessions.map((sess) => {
                  const isActive = report?.targetUrl === sess.url;
                  return (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => {
                        setUrlInput(sess.url);
                        setErrorInfo(null);
                        setProbeMap({});
                        setReport(sess.report);
                        setActiveTab('all');
                        setFilterQuery('');
                        setFormatFilter('ALL');
                        setQualityFilter('ALL');
                        probeAssetSizes(sess.report);
                      }}
                      className={`inline-flex max-w-xs cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-left font-mono text-[11px] transition-transform duration-150 active:scale-95 ${isActive
                          ? 'border-[#00FF88]/50 bg-[#00FF88]/15 text-[#00FF88]'
                          : 'border-white/12 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                        }`}
                    >
                      <span className="truncate">{sess.title}</span>
                      <span className="shrink-0 rounded bg-black/40 px-1.5 py-0.5 text-[10px]">
                        {sess.totalAssets}
                      </span>
                    </button>
                  );
                })}
              </div>
            </SpatialGlassCard>
          )}

          {/* Error / Restricted Access Banner */}
          {errorInfo && (
            <SpatialGlassCard
              className="border-[#FFB800]/35 p-5"
              accentColor="rgba(255, 184, 0, 0.16)"
              interactive={false}
            >
              <div className="flex items-start gap-3">
                <div className="rounded-xl border border-[#FFB800]/35 bg-[#FFB800]/12 p-2.5 text-[#FFB800]">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div className="flex-1">
                  <div className="font-mono text-xs font-semibold tracking-widest text-[#FFB800] uppercase">
                    {errorInfo.code || 'ACCESS NOTICE'}
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-slate-200">
                    {errorInfo.message}
                  </p>
                  {normalizedUrl && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <a
                        href={normalizedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-3 py-1.5 font-mono text-[10px] tracking-wider text-[#00F0FF] uppercase active:scale-95"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open in Browser Tab
                      </a>
                      <button
                        type="button"
                        onClick={() => setShowLiveScreen(true)}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-wider text-slate-200 uppercase active:scale-95"
                      >
                        <Monitor className="h-3.5 w-3.5" />
                        Try Live Screen
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowLiveScreen(false);
                          setShowImportHtml(true);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-3 py-1.5 font-mono text-[10px] tracking-wider text-violet-200 uppercase active:scale-95"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        Import Saved HTML
                      </button>
                      <a
                        href={buildDownloadUrl(normalizedUrl)}
                        download
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF88]/35 bg-[#00FF88]/10 px-3 py-1.5 font-mono text-[10px] tracking-wider text-[#00FF88] uppercase active:scale-95"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Direct Save URL
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </SpatialGlassCard>
          )}

          {/* Local HTML Upload / Paste Drawer */}
          {showImportHtml && (
            <ImportHtmlPanel
              defaultBaseUrl={normalizedUrl || 'https://example.com/'}
              loading={loading}
              onExtractHtml={runLocalHtmlExtraction}
              onClose={() => setShowImportHtml(false)}
            />
          )}

          {/* Embedded Live Screen Viewport */}
          {showLiveScreen && normalizedUrl && (
            <LiveScreenPanel
              targetUrl={normalizedUrl}
              onClose={() => setShowLiveScreen(false)}
              onOpenImportHtml={() => {
                setShowLiveScreen(false);
                setShowImportHtml(true);
              }}
            />
          )}

          {/* Loading Skeleton */}
          {loading && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="glass-panel h-52 rounded-[24px] p-5 lg:col-span-7">
                  <div className="hud-skeleton-bar h-4 w-40 rounded-full" />
                  <div className="hud-skeleton-bar mt-4 h-7 w-3/4 rounded-xl" />
                  <div className="hud-skeleton-bar mt-3 h-4 w-1/2 rounded-full" />
                  <div className="mt-6 grid grid-cols-4 gap-3">
                    <div className="hud-skeleton-bar h-14 rounded-2xl" />
                    <div className="hud-skeleton-bar h-14 rounded-2xl" />
                    <div className="hud-skeleton-bar h-14 rounded-2xl" />
                    <div className="hud-skeleton-bar h-14 rounded-2xl" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4 lg:col-span-5">
                  <div className="glass-panel h-24 rounded-[24px] p-4">
                    <div className="hud-skeleton-bar h-full rounded-xl" />
                  </div>
                  <div className="glass-panel h-24 rounded-[24px] p-4">
                    <div className="hud-skeleton-bar h-full rounded-xl" />
                  </div>
                  <div className="glass-panel h-24 rounded-[24px] p-4">
                    <div className="hud-skeleton-bar h-full rounded-xl" />
                  </div>
                  <div className="glass-panel h-24 rounded-[24px] p-4">
                    <div className="hud-skeleton-bar h-full rounded-xl" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Extraction Results */}
          {!loading && report && (
            <ErrorBoundary onReset={() => setReport(null)}>
              <BentoTelemetryGrid report={report} />

              <FormatMatrixPanel
                report={report}
                formatFilter={formatFilter}
                onSelectFormat={(fmt) => setFormatFilter(fmt)}
                onExportJson={handleExportJson}
                onExportCsv={handleExportCsv}
              />

              {/* Filter & Category Controls */}
              <div className="glass-panel flex flex-col justify-between gap-3 rounded-[24px] p-3.5 sm:flex-row sm:items-center">
                <div className="flex flex-wrap items-center gap-2">
                  {tabs.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-mono text-[11px] tracking-wider uppercase transition-transform duration-150 active:scale-95 ${active
                            ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                          }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{tab.label}</span>
                        <span className="rounded-full bg-black/40 px-1.5 py-0.5 text-[10px]">
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={formatFilter}
                    onChange={(e) => setFormatFilter(e.target.value)}
                    aria-label="Filter by format"
                    className="glass-subsurface cursor-pointer rounded-full px-3 py-1.5 font-mono text-[11px] text-slate-200 focus:outline-none"
                  >
                    <option value="ALL" className="bg-[#080C16]">
                      ALL FORMATS
                    </option>
                    {availableFilters.formats.map((fmt) => (
                      <option key={fmt} value={fmt} className="bg-[#080C16]">
                        {fmt}
                      </option>
                    ))}
                  </select>

                  <select
                    value={qualityFilter}
                    onChange={(e) => setQualityFilter(e.target.value)}
                    aria-label="Filter by quality"
                    className="glass-subsurface cursor-pointer rounded-full px-3 py-1.5 font-mono text-[11px] text-slate-200 focus:outline-none"
                  >
                    <option value="ALL" className="bg-[#080C16]">
                      ALL QUALITIES
                    </option>
                    {availableFilters.qualities.map((qual) => (
                      <option key={qual} value={qual} className="bg-[#080C16]">
                        {qual}
                      </option>
                    ))}
                  </select>

                  <div className="glass-subsurface flex items-center rounded-full px-3.5 py-1.5 sm:w-52">
                    <Search className="mr-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={filterQuery}
                      onChange={(e) => setFilterQuery(e.target.value)}
                      placeholder="Filter assets..."
                      className="w-full bg-transparent font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {(formatFilter !== 'ALL' || qualityFilter !== 'ALL' || filterQuery.trim()) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#00F0FF]/35 bg-[#00F0FF]/10 px-4 py-2 font-mono text-[11px] text-[#00F0FF]">
                  <span>
                    FILTER ACTIVE:
                    {formatFilter !== 'ALL' ? ` FORMAT=${formatFilter}` : ''}
                    {qualityFilter !== 'ALL' ? ` QUALITY=${qualityFilter}` : ''}
                    {filterQuery.trim() ? ` SEARCH="${filterQuery.trim()}"` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFormatFilter('ALL');
                      setQualityFilter('ALL');
                      setFilterQuery('');
                    }}
                    className="cursor-pointer rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/15 px-2.5 py-1 text-[10px] uppercase active:scale-95"
                  >
                    Show All Formats
                  </button>
                </div>
              )}

              {/* Page Content & Text Module */}
              {(activeTab === 'all' || activeTab === 'content') && (
                <section className="space-y-3">
                  <PageContentSection report={report} />
                </section>
              )}

              {/* Images Section */}
              {(activeTab === 'all' || activeTab === 'images') &&
                filteredAssets.images.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                      <h2 className="font-mono text-xs font-semibold tracking-[0.2em] text-[#00F0FF] uppercase">
                        IMAGES ({filteredAssets.images.length})
                      </h2>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {filteredAssets.images.map((item) => (
                        <ImageAssetCard
                          key={`${report.targetUrl}-${item.id}`}
                          item={item}
                          probeMap={probeMap}
                          preferredFormat={formatFilter}
                        />
                      ))}
                    </div>
                  </section>
                )}

              {/* Videos & Seasons/Episodes Section */}
              {(activeTab === 'all' || activeTab === 'videos') &&
                (filteredAssets.videos.length > 0 ||
                  filteredAssets.videoEmbeds.length > 0 ||
                  filteredAssets.videoLinks.length > 0 ||
                  filteredAssets.episodes.length > 0 ||
                  (report.assets.catalogMeta?.relatedItems?.length ?? 0) > 0) && (
                  <section className="space-y-4">
                    {(filteredAssets.videos.length > 0 ||
                      filteredAssets.videoEmbeds.length > 0 ||
                      filteredAssets.videoLinks.length > 0) && (
                      <>
                        <h2 className="px-1 font-mono text-xs font-semibold tracking-[0.2em] text-[#8B5CF6] uppercase">
                          PLAYABLE &amp; DOWNLOADABLE VIDEOS (
                          {filteredAssets.videos.length +
                            filteredAssets.videoEmbeds.length +
                            filteredAssets.videoLinks.length}
                          )
                        </h2>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {filteredAssets.videos.map((item) => (
                            <VideoAssetCard
                              key={`${report.targetUrl}-${item.id}`}
                              item={item}
                              probeMap={probeMap}
                              preferredFormat={formatFilter}
                            />
                          ))}
                          {filteredAssets.videoEmbeds.map((emb) => (
                            <VideoEmbedCard key={`${report.targetUrl}-${emb.id}`} embed={emb} />
                          ))}
                          {filteredAssets.videoLinks.map((vl) => (
                            <VideoLinkCard
                              key={`${report.targetUrl}-${vl.id}`}
                              item={vl}
                              onScanUrl={(target) => {
                                setUrlInput(target);
                                runInspection(target);
                              }}
                            />
                          ))}
                        </div>
                      </>
                    )}

                    <EpisodesAndCatalogSection
                      episodes={filteredAssets.episodes}
                      catalogMeta={report.assets.catalogMeta}
                      onScanUrl={(target) => {
                        setUrlInput(target);
                        runInspection(target);
                      }}
                    />
                  </section>
                )}

              {/* Audio Section */}
              {(activeTab === 'all' || activeTab === 'audio') &&
                filteredAssets.audio.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="px-1 font-mono text-xs font-semibold tracking-[0.2em] text-[#00FF88] uppercase">
                      AUDIO STREAMS &amp; CLIPS ({filteredAssets.audio.length})
                    </h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {filteredAssets.audio.map((item) => (
                        <AudioAssetCard
                          key={`${report.targetUrl}-${item.id}`}
                          item={item}
                          probeMap={probeMap}
                          preferredFormat={formatFilter}
                        />
                      ))}
                    </div>
                  </section>
                )}

              {/* Icons, Fonts & Inline Vectors */}
              {(activeTab === 'all' || activeTab === 'icons-fonts') && (
                <section className="space-y-3">
                  <IconsAndFontsSection
                    report={{
                      ...report,
                      assets: {
                        ...report.assets,
                        icons: filteredAssets.icons,
                        fonts: filteredAssets.fonts,
                      },
                    }}
                    probeMap={probeMap}
                  />
                </section>
              )}

              {/* Data, Tables, Documents & Source */}
              {(activeTab === 'all' || activeTab === 'data') && (
                <section className="space-y-3">
                  <h2 className="px-1 font-mono text-xs font-semibold tracking-[0.2em] text-[#FFB800] uppercase">
                    STRUCTURED DATA, TABLES &amp; SOURCE LINKS
                  </h2>
                  <DataAndTablesSection report={report} probeMap={probeMap} />
                </section>
              )}

              {/* Empty Filtered State */}
              {((activeTab === 'images' && filteredAssets.images.length === 0) ||
                (activeTab === 'videos' &&
                  filteredAssets.videos.length === 0 &&
                  filteredAssets.videoEmbeds.length === 0 &&
                  filteredAssets.videoLinks.length === 0 &&
                  filteredAssets.episodes.length === 0) ||
                (activeTab === 'audio' && filteredAssets.audio.length === 0) ||
                (activeTab === 'icons-fonts' &&
                  filteredAssets.icons.length === 0 &&
                  filteredAssets.fonts.length === 0 &&
                  (report.assets.inlineSvgs?.length ?? 0) === 0) ||
                (activeTab === 'content' && !report.pageContent?.plainText)) && (
                  <SpatialGlassCard className="p-8 text-center" interactive={false}>
                    <p className="font-mono text-xs tracking-widest text-slate-400 uppercase">
                      No matching public items detected in this module for the current URL.
                    </p>
                  </SpatialGlassCard>
                )}
            </ErrorBoundary>
          )}

          {/* Initial Empty State */}
          {!loading && !report && !errorInfo && (
            <SpatialGlassCard className="p-8 text-center" interactive={false}>
              <div className="mx-auto max-w-xl space-y-2">
                <div className="font-mono text-xs tracking-[0.2em] text-[#00F0FF] uppercase">
                  READY FOR TELEMETRY ACQUISITION
                </div>
                <p className="text-sm text-slate-300">
                  Enter any publicly accessible HTTP/HTTPS URL above to inspect its
                  images, HTML5 video and audio sources, OpenGraph/JSON-LD metadata,
                  HTML tables, and downloadable documents.
                </p>
              </div>
            </SpatialGlassCard>
          )}
        </main>
      </div>
    </div>
  );
}
