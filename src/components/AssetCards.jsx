import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  AudioLines,
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Film,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Sparkles,
  Table as TableIcon,
  Tag,
  Type,
} from 'lucide-react';
import SpatialGlassCard from './SpatialGlassCard.jsx';
import {
  buildDownloadUrl,
  buildPreviewUrl,
  classifyQuality,
  downloadTextFile,
  formatBytes,
  formatDuration,
  tableToCsv,
} from '../utils/exportUtils.js';

function CopyUrlButton({ text }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copy source URL"
      className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-white/12 bg-white/5 px-2.5 py-1.5 font-mono text-[10px] tracking-wider text-slate-300 uppercase transition-transform duration-150 hover:border-white/25 hover:text-white active:scale-95"
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-[#00FF88]" />
          <span className="text-[#00FF88]">COPIED</span>
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" />
          <span>URL</span>
        </>
      )}
    </button>
  );
}

function TelemetryBadges({ period, quality, sizeText, mime }) {
  if (!period && !quality && !sizeText && !mime) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {period && (
        <span className="inline-flex items-center gap-1 rounded-lg border border-[#00FF88]/25 bg-[#00FF88]/10 px-2 py-0.5 font-mono text-[10px] text-[#00FF88]">
          <Clock className="h-3 w-3" />
          {period}
        </span>
      )}
      {quality && (
        <span className="inline-flex items-center gap-1 rounded-lg border border-[#00F0FF]/25 bg-[#00F0FF]/10 px-2 py-0.5 font-mono text-[10px] text-[#00F0FF]">
          <Sparkles className="h-3 w-3" />
          {quality}
        </span>
      )}
      {sizeText && (
        <span className="inline-flex items-center gap-1 rounded-lg border border-[#FFB800]/25 bg-[#FFB800]/10 px-2 py-0.5 font-mono text-[10px] text-[#FFB800]">
          <HardDrive className="h-3 w-3" />
          {sizeText}
        </span>
      )}
      {mime && (
        <span className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-300 uppercase">
          {mime}
        </span>
      )}
    </div>
  );
}

function VariantSelectorDropdown({
  variants,
  selectedIdx,
  onSelect,
  accentClass = 'focus:border-[#00F0FF]/50',
}) {
  if (!variants || variants.length === 0) return null;
  if (variants.length === 1) {
    const v = variants[0];
    return (
      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#040711]/70 px-2.5 py-1.5 font-mono text-[10px]">
        <span className="tracking-wider text-slate-400 uppercase">STREAM OPTION</span>
        <span className="truncate font-semibold text-slate-200 uppercase">
          {v.optionLabel ||
            `${(v.extension || 'FILE').toUpperCase()}${v.quality ? ` • ${v.quality}` : ''}`}
        </span>
      </div>
    );
  }
  return (
    <div className="mt-2.5 space-y-1.5">
      <div className="flex items-center justify-between font-mono text-[10px] tracking-widest text-slate-400 uppercase">
        <span>FORMAT &amp; QUALITY</span>
        <span className="text-slate-300">{variants.length} OPTIONS</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {variants.map((v, idx) => {
          const label = (v.extension || v.mimeType?.split('/').pop() || 'FILE').toUpperCase();
          const isSelected = idx === selectedIdx;
          return (
            <button
              key={v.url + idx}
              type="button"
              onClick={() => onSelect(idx)}
              className={`cursor-pointer rounded-lg border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase transition-transform active:scale-95 ${
                isSelected
                  ? 'border-[#00F0FF] bg-[#00F0FF]/20 text-[#00F0FF]'
                  : 'border-white/12 bg-white/5 text-slate-300 hover:border-white/30'
              }`}
            >
              {label}
              {v.quality ? ` · ${v.quality}` : ''}
            </button>
          );
        })}
      </div>
      <select
        value={selectedIdx}
        onChange={(e) => onSelect(Number(e.target.value))}
        aria-label="Select format and quality"
        className={`glass-subsurface w-full cursor-pointer rounded-xl px-2.5 py-1.5 font-mono text-[11px] text-slate-100 focus:outline-none ${accentClass}`}
      >
        {variants.map((v, idx) => (
          <option key={v.url + idx} value={idx} className="bg-[#080C16] text-slate-100">
            {v.optionLabel ||
              `${(v.extension || 'FILE').toUpperCase()}${v.quality ? ` • ${v.quality}` : ''}`}
          </option>
        ))}
      </select>
    </div>
  );
}

export function ImageAssetCard({ item, probeMap = {}, preferredFormat = 'ALL' }) {
  const variants =
    item.variants && item.variants.length > 0 ? item.variants : [item];
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (!preferredFormat || preferredFormat === 'ALL') return;
    const matchIdx = variants.findIndex(
      (v) => (v.extension || '').toUpperCase() === preferredFormat
    );
    if (matchIdx !== -1) setSelectedIdx(matchIdx);
  }, [preferredFormat, item.id]);

  const active = variants[selectedIdx] || item;
  const probeMeta = probeMap[active.url];
  const isDataUri = Boolean(active.isDataUri || active.url?.startsWith('data:'));

  const isSvg =
    active.extension === 'svg' ||
    (active.mimeType || probeMeta?.contentType || '').toLowerCase().includes('svg');
  const [previewState, setPreviewState] = useState({
    url: active.url,
    stage: isDataUri || isSvg ? 'direct' : 'proxy',
  });
  const [dims, setDims] = useState({
    url: active.url,
    width: active.width || null,
    height: active.height || null,
  });

  const currentStage =
    previewState.url === active.url
      ? previewState.stage
      : isDataUri || isSvg
        ? 'direct'
        : 'proxy';
  const currentDims =
    dims.url === active.url
      ? dims
      : { width: active.width || null, height: active.height || null };

  const qualityLabel = classifyQuality(
    currentDims.width,
    currentDims.height,
    active.quality
  );
  const sizeText = probeMeta?.byteSize
    ? formatBytes(probeMeta.byteSize)
    : active.declaredSize || '';
  const mimeLabel =
    (probeMeta?.contentType || active.mimeType || '').split('/').pop() ||
    active.extension?.toUpperCase() ||
    '';

  const activeSrc =
    currentStage === 'proxy' ? buildPreviewUrl(active.url) : active.url;

  return (
    <SpatialGlassCard
      className="flex flex-col p-3.5"
      accentColor="rgba(0, 240, 255, 0.16)"
      radiusClass="rounded-[20px]"
    >
      <div className="glass-subsurface relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl">
        {currentStage !== 'failed' ? (
          <img
            key={active.url + currentStage}
            src={activeSrc}
            alt={item.label || active.filename}
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth && img.naturalHeight) {
                setDims({
                  url: active.url,
                  width: img.naturalWidth,
                  height: img.naturalHeight,
                });
              }
            }}
            onError={() => {
              setPreviewState({
                url: active.url,
                stage: currentStage === 'proxy' ? 'direct' : 'failed',
              });
            }}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex flex-col items-center gap-1.5 px-4 text-center text-slate-400">
            <ImageIcon className="h-7 w-7 text-[#00F0FF]/70" />
            <span className="font-mono text-[10px] tracking-widest uppercase">
              PREVIEW UNAVAILABLE
            </span>
          </div>
        )}
        {active.extension && (
          <span className="absolute top-2 right-2 rounded-lg border border-white/15 bg-[#030712]/80 px-2 py-0.5 font-mono text-[10px] tracking-widest text-[#00F0FF] uppercase">
            {active.extension}
          </span>
        )}
      </div>

      <div className="mt-3 flex-1">
        <div
          className="line-clamp-2 text-sm font-medium text-white"
          title={item.label || active.filename}
        >
          {item.label || active.filename}
        </div>
        <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
          {item.label ? active.filename : (item.sources || []).join(', ')}
        </div>
        <TelemetryBadges
          quality={qualityLabel}
          sizeText={sizeText}
          mime={mimeLabel}
        />
        <VariantSelectorDropdown
          variants={variants}
          selectedIdx={selectedIdx}
          onSelect={setSelectedIdx}
        />
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <CopyUrlButton text={active.url} />
        <a
          href={isDataUri ? active.url : buildDownloadUrl(active.url, active.filename)}
          download={active.filename}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-3 py-1.5 font-mono text-[11px] font-medium tracking-wider text-[#00F0FF] uppercase transition-transform duration-150 hover:bg-[#00F0FF]/20 active:scale-95"
        >
          <Download className="h-3.5 w-3.5" />
          Download
        </a>
      </div>
    </SpatialGlassCard>
  );
}

export function VideoAssetCard({ item, probeMap = {}, preferredFormat = 'ALL' }) {
  const baseVariants =
    item.variants && item.variants.length > 0 ? item.variants : [item];
  const [extraVariants, setExtraVariants] = useState([]);
  const allVariants = [...baseVariants, ...extraVariants];
  const [selectedIdx, setSelectedIdx] = useState(0);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);

  useEffect(() => {
    if (!preferredFormat || preferredFormat === 'ALL') return;
    const matchIdx = allVariants.findIndex(
      (v) => (v.extension || '').toUpperCase() === preferredFormat
    );
    if (matchIdx !== -1) setSelectedIdx(matchIdx);
  }, [preferredFormat, item.id]);
  const active = allVariants[selectedIdx] || item;
  const probeMeta = probeMap[active.url];

  const [playStage, setPlayStage] = useState({
    url: active.url,
    stage: 'proxy',
  });
  const currentPlayStage =
    playStage.url === active.url ? playStage.stage : 'proxy';

  const [liveMeta, setLiveMeta] = useState({
    url: active.url,
    duration: active.duration || item.duration || '',
    width: active.width || null,
    height: active.height || null,
  });
  const [manifestLoading, setManifestLoading] = useState(false);
  const [manifestInfo, setManifestInfo] = useState(null);
  const [manifestError, setManifestError] = useState('');
  const [hlsLevels, setHlsLevels] = useState([]);
  const [hlsLevelIdx, setHlsLevelIdx] = useState(-1);

  const isHlsStream =
    active.extension === 'm3u8' ||
    (active.mimeType || '').toLowerCase().includes('mpegurl');

  const inspectManifest = async (targetUrl) => {
    setManifestLoading(true);
    setManifestError('');
    try {
      const res = await fetch('/api/inspect-manifest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        setManifestError(data?.error?.message || 'Unable to inspect manifest.');
        return;
      }
      setManifestInfo(data);
      if (data.duration) {
        setLiveMeta((prev) => ({ ...prev, duration: data.duration }));
      }
      if (!data.encrypted && Array.isArray(data.variants) && data.variants.length > 0) {
        const mapped = data.variants
          .filter((v) => !allVariants.some((existing) => existing.url === v.url))
          .map((v, idx) => ({
            id: `hls-var-${idx}`,
            url: v.url,
            filename: `${active.filename.replace(/\.[^.]+$/, '')}_${v.quality || v.resolution || idx + 1}.m3u8`,
            extension: 'm3u8',
            mimeType: 'application/vnd.apple.mpegurl',
            quality: v.quality || v.resolution || '',
            isStreamManifest: true,
            optionLabel: `HLS • ${v.quality || v.resolution || `Variant ${idx + 1}`}${v.bandwidthKbps ? ` (${v.bandwidthKbps} kbps)` : ''}`,
          }));
        if (mapped.length > 0) {
          setExtraVariants((prev) => [...prev, ...mapped]);
        }
      }
    } catch {
      setManifestError('Network error while inspecting manifest.');
    } finally {
      setManifestLoading(false);
    }
  };

  // Auto-inspect HLS manifests and attach hls.js player for unencrypted streams
  useEffect(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setHlsLevels([]);
    setHlsLevelIdx(-1);

    if (!isHlsStream) return;

    let cancelled = false;
    (async () => {
      await inspectManifest(active.url);
    })();

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [active.url]);

  useEffect(() => {
    if (
      !isHlsStream ||
      !manifestInfo ||
      manifestInfo.encrypted ||
      manifestInfo.kind !== 'hls'
    ) {
      return;
    }
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const hlsSource = buildPreviewUrl(active.url);
    if (Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(hlsSource);
      hls.attachMedia(videoEl);
      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        setHlsLevels(data.levels || []);
        setHlsLevelIdx(-1);
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data?.fatal) {
          setManifestError('Unable to stream this HLS playlist in browser; use Download Manifest.');
        }
      });
      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = hlsSource;
    }
  }, [active.url, isHlsStream, manifestInfo]);

  const currentMeta =
    liveMeta.url === active.url
      ? liveMeta
      : {
          duration: active.duration || item.duration || '',
          width: active.width || null,
          height: active.height || null,
        };

  const qualityLabel = classifyQuality(
    currentMeta.width,
    currentMeta.height,
    active.quality
  );
  const sizeText = probeMeta?.byteSize
    ? formatBytes(probeMeta.byteSize)
    : active.declaredSize || '';
  const mimeLabel =
    probeMeta?.contentType ||
    active.mimeType ||
    active.extension?.toUpperCase() ||
    '';

  const canPlayStandardVideo = !active.isStreamManifest && currentPlayStage !== 'failed';
  const canPlayUnencryptedHls =
    isHlsStream && manifestInfo && !manifestInfo.encrypted;
  const standardVideoSrc =
    currentPlayStage === 'proxy' ? buildPreviewUrl(active.url) : active.url;

  return (
    <SpatialGlassCard
      className="flex flex-col p-4"
      accentColor="rgba(139, 92, 246, 0.2)"
      radiusClass="rounded-[20px]"
    >
      <div className="glass-subsurface relative overflow-hidden rounded-2xl">
        {canPlayStandardVideo ? (
          <video
            key={active.url + currentPlayStage}
            ref={videoRef}
            controls
            playsInline
            preload="metadata"
            poster={active.poster ? buildPreviewUrl(active.poster) : undefined}
            src={standardVideoSrc}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setLiveMeta({
                url: active.url,
                duration:
                  formatDuration(v.duration) ||
                  active.duration ||
                  item.duration ||
                  '',
                width: v.videoWidth || active.width || null,
                height: v.videoHeight || active.height || null,
              });
            }}
            onError={() => {
              setPlayStage({
                url: active.url,
                stage: currentPlayStage === 'proxy' ? 'direct' : 'failed',
              });
            }}
            className="aspect-video w-full bg-black/50 object-contain"
          />
        ) : canPlayUnencryptedHls ? (
          <video
            key={`hls-${active.url}`}
            ref={videoRef}
            controls
            playsInline
            preload="metadata"
            poster={active.poster ? buildPreviewUrl(active.poster) : undefined}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setLiveMeta({
                url: active.url,
                duration:
                  formatDuration(v.duration) ||
                  manifestInfo.duration ||
                  active.duration ||
                  item.duration ||
                  '',
                width: v.videoWidth || active.width || null,
                height: v.videoHeight || active.height || null,
              });
            }}
            className="aspect-video w-full bg-black/50 object-contain"
          />
        ) : (
          <div className="flex min-h-[180px] flex-col items-center justify-center gap-2.5 p-4 text-center">
            <Film className="h-8 w-8 text-[#8B5CF6]" />
            <div className="font-mono text-xs text-slate-200">
              {active.isStreamManifest
                ? `Adaptive Stream Manifest (${(active.extension || 'HLS').toUpperCase()})`
                : 'Inline Video Playback Unavailable'}
            </div>
            <p className="max-w-xs text-xs text-slate-400">
              {manifestInfo?.encrypted
                ? manifestInfo.drmNotice
                : active.isStreamManifest
                  ? 'Inspecting stream manifest for unencrypted quality variants & playback...'
                  : 'This remote video server blocked inline streaming; you can open or download it below.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {active.isStreamManifest && (
                <button
                  type="button"
                  disabled={manifestLoading}
                  onClick={() => inspectManifest(active.url)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-3 py-1.5 font-mono text-[10px] font-medium tracking-wider text-[#00F0FF] uppercase transition-transform duration-150 hover:bg-[#00F0FF]/20 active:scale-95 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {manifestLoading ? 'Inspecting...' : 'Inspect Stream Manifest'}
                </button>
              )}
              <a
                href={active.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] text-slate-200 uppercase hover:text-[#00F0FF]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Video URL
              </a>
            </div>
          </div>
        )}
      </div>

      {canPlayUnencryptedHls && hlsLevels.length > 0 && (
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] tracking-widest text-[#00FF88] uppercase">
            HLS PLAYER QUALITY
          </span>
          <select
            value={hlsLevelIdx}
            onChange={(e) => {
              const lvl = Number(e.target.value);
              setHlsLevelIdx(lvl);
              if (hlsRef.current) {
                hlsRef.current.currentLevel = lvl;
              }
            }}
            aria-label="Select live HLS playback quality"
            className="glass-subsurface cursor-pointer rounded-xl px-2.5 py-1 font-mono text-[11px] text-slate-100 focus:outline-none"
          >
            <option value={-1} className="bg-[#080C16]">
              AUTO (Adaptive)
            </option>
            {hlsLevels.map((lvl, idx) => (
              <option key={idx} value={idx} className="bg-[#080C16]">
                {lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`}
                {lvl.bitrate ? ` • ${Math.round(lvl.bitrate / 1000)} kbps` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="mt-3">
        <div
          className="line-clamp-2 text-sm font-medium text-white"
          title={item.label || active.filename}
        >
          {item.label || active.filename}
        </div>
        <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
          {item.label ? active.filename : (item.sources || []).join(', ')}
        </div>
        <TelemetryBadges
          period={currentMeta.duration}
          quality={qualityLabel}
          sizeText={sizeText}
          mime={mimeLabel}
        />
        <VariantSelectorDropdown
          variants={allVariants}
          selectedIdx={selectedIdx}
          onSelect={setSelectedIdx}
          accentClass="focus:border-[#8B5CF6]/50"
        />
      </div>

      {manifestError && (
        <div className="mt-2 flex items-center gap-2 rounded-xl border border-[#FFB800]/25 bg-[#FFB800]/10 px-2.5 py-1.5 text-xs text-[#FFB800]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{manifestError}</span>
        </div>
      )}

      {manifestInfo && !manifestInfo.encrypted && (
        <div className="glass-subsurface mt-2.5 space-y-2 rounded-xl p-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-[#00FF88] uppercase">
            <span>UNENCRYPTED {manifestInfo.kind?.toUpperCase()} MANIFEST</span>
            <span>
              {manifestInfo.segmentCount > 0
                ? `${manifestInfo.segmentCount} SEGMENTS`
                : `${manifestInfo.variants?.length || 0} VARIANTS`}
            </span>
          </div>
          {manifestInfo.variants?.length > 0 && (
            <div className="max-h-36 space-y-1.5 overflow-auto">
              {manifestInfo.variants.map((v, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5"
                >
                  <div className="min-w-0 font-mono text-[10px] text-slate-200">
                    <span className="text-[#00F0FF]">
                      {v.quality || v.resolution || `Variant ${idx + 1}`}
                    </span>
                    {v.bandwidthKbps ? ` • ${v.bandwidthKbps} kbps` : ''}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => inspectManifest(v.url)}
                      className="cursor-pointer rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-slate-300 uppercase hover:text-[#00F0FF]"
                    >
                      Period
                    </button>
                    <a
                      href={buildDownloadUrl(v.url)}
                      download
                      className="rounded border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-1.5 py-0.5 font-mono text-[9px] text-violet-200 uppercase"
                    >
                      Save
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {manifestInfo?.encrypted && (
        <div className="mt-2 flex items-center gap-2 rounded-xl border border-[#FFB800]/30 bg-[#FFB800]/10 px-2.5 py-1.5 text-xs text-[#FFB800]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{manifestInfo.drmNotice}</span>
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <CopyUrlButton text={active.url} />
        <a
          href={buildDownloadUrl(active.url, active.filename)}
          download={active.filename}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#8B5CF6]/45 bg-[#8B5CF6]/15 px-3 py-1.5 font-mono text-[11px] font-medium tracking-wider text-violet-200 uppercase transition-transform duration-150 hover:bg-[#8B5CF6]/25 active:scale-95"
        >
          <Download className="h-3.5 w-3.5" />
          {active.isStreamManifest ? 'Download Manifest' : 'Download Video'}
        </a>
      </div>
    </SpatialGlassCard>
  );
}

export function VideoEmbedCard({ embed }) {
  return (
    <SpatialGlassCard
      className="flex flex-col p-4"
      accentColor="rgba(139, 92, 246, 0.2)"
      radiusClass="rounded-[20px]"
    >
      <div className="glass-subsurface overflow-hidden rounded-2xl">
        <iframe
          src={embed.url}
          title={embed.title || 'Embedded Video Player'}
          referrerPolicy="no-referrer"
          allowFullScreen
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          className="aspect-video w-full bg-black/50"
        />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-white">
            {embed.title || 'Embedded Video Frame'}
          </div>
          <div className="truncate font-mono text-[11px] text-slate-400">
            {embed.url}
          </div>
        </div>
        <a
          href={embed.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-3 py-1.5 font-mono text-[10px] tracking-wider text-violet-200 uppercase active:scale-95"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open
        </a>
      </div>
    </SpatialGlassCard>
  );
}

export function VideoLinkCard({ item, onScanUrl }) {
  const [posterError, setPosterError] = useState(false);

  return (
    <SpatialGlassCard
      className="flex flex-col p-4"
      accentColor="rgba(139, 92, 246, 0.2)"
      radiusClass="rounded-[20px]"
    >
      <div className="glass-subsurface relative flex aspect-video items-center justify-center overflow-hidden rounded-2xl bg-black/50">
        {item.poster && !posterError ? (
          <img
            src={buildPreviewUrl(item.poster)}
            alt={item.title || 'Linked Video'}
            loading="lazy"
            onError={() => setPosterError(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <Film className="h-9 w-9 text-[#8B5CF6]/70" />
        )}
        <div className="pointer-events-none absolute top-2 left-2 rounded-lg border border-[#8B5CF6]/45 bg-[#080C16]/85 px-2 py-0.5 font-mono text-[9px] tracking-wider text-violet-200 uppercase">
          VIDEO PAGE CARD
        </div>
        {item.duration && (
          <div className="pointer-events-none absolute right-2 bottom-2 flex items-center gap-1 rounded-lg border border-white/15 bg-black/80 px-2 py-0.5 font-mono text-[10px] text-white">
            <Clock className="h-3 w-3 text-[#8B5CF6]" />
            {item.duration}
          </div>
        )}
      </div>

      <div className="mt-3 min-w-0 flex-1">
        <div className="line-clamp-2 text-sm font-semibold text-white">
          {item.title || 'Linked Video Page'}
        </div>
        <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
          {item.url}
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        {onScanUrl && (
          <button
            type="button"
            onClick={() => onScanUrl(item.url)}
            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#8B5CF6]/45 bg-[#8B5CF6]/18 px-3 py-1.5 font-mono text-[10px] font-medium tracking-wider text-violet-200 uppercase transition-transform duration-150 hover:bg-[#8B5CF6]/30 active:scale-95"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Extract Streams &amp; Qualities
          </button>
        )}
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-wider text-slate-300 uppercase hover:text-[#00F0FF] active:scale-95"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open
        </a>
      </div>
    </SpatialGlassCard>
  );
}

export function EpisodesAndCatalogSection({
  episodes = [],
  catalogMeta = {},
  onScanUrl,
}) {
  const seasons = Array.from(
    new Set(episodes.map((ep) => ep.seasonTitle || 'Episodes'))
  );
  const [selectedSeason, setSelectedSeason] = useState('ALL');

  const activeSeason =
    selectedSeason === 'ALL' || seasons.includes(selectedSeason)
      ? selectedSeason
      : 'ALL';

  const visibleEpisodes =
    activeSeason === 'ALL'
      ? episodes
      : episodes.filter((ep) => (ep.seasonTitle || 'Episodes') === activeSeason);

  const {
    audioLanguages = [],
    subtitles = [],
    cast = [],
    genres = [],
    contentAdvisory = [],
    relatedItems = [],
  } = catalogMeta || {};

  const hasCatalogDetails =
    audioLanguages.length > 0 ||
    subtitles.length > 0 ||
    cast.length > 0 ||
    genres.length > 0;

  if (
    episodes.length === 0 &&
    !hasCatalogDetails &&
    relatedItems.length === 0
  ) {
    return null;
  }

  return (
    <div className="space-y-4">
      {episodes.length > 0 && (
        <SpatialGlassCard className="p-5" accentColor="rgba(139, 92, 246, 0.16)">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-xs tracking-widest text-[#8B5CF6] uppercase">
              <Film className="h-4 w-4" />
              <span>
                SEASONS &amp; EPISODES CATALOG ({episodes.length} EPISODES •{' '}
                {seasons.length} {seasons.length === 1 ? 'SEASON' : 'SEASONS'})
              </span>
            </div>
            {seasons.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedSeason('ALL')}
                  className={`cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] uppercase transition-transform active:scale-95 ${
                    activeSeason === 'ALL'
                      ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-violet-200'
                      : 'border-white/12 bg-white/5 text-slate-300 hover:border-white/25'
                  }`}
                >
                  All ({episodes.length})
                </button>
                {seasons.map((sName) => {
                  const sCount = episodes.filter(
                    (e) => (e.seasonTitle || 'Episodes') === sName
                  ).length;
                  return (
                    <button
                      key={sName}
                      type="button"
                      onClick={() => setSelectedSeason(sName)}
                      className={`cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] uppercase transition-transform active:scale-95 ${
                        activeSeason === sName
                          ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-violet-200'
                          : 'border-white/12 bg-white/5 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {sName} ({sCount})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {visibleEpisodes.map((ep) => (
              <div
                key={ep.id}
                className="glass-subsurface flex flex-col overflow-hidden rounded-2xl p-3"
              >
                <div className="relative aspect-video overflow-hidden rounded-xl bg-black/60">
                  {ep.posterUrl ? (
                    <img
                      src={buildPreviewUrl(ep.posterUrl)}
                      alt={ep.title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <Film className="h-7 w-7 text-slate-600" />
                    </div>
                  )}
                  <div className="pointer-events-none absolute top-2 left-2 rounded-md border border-[#8B5CF6]/45 bg-[#060913]/85 px-2 py-0.5 font-mono text-[9px] text-violet-200 uppercase">
                    {ep.seasonTitle}
                    {ep.episodeNumber ? ` • EP ${ep.episodeNumber}` : ''}
                  </div>
                  {ep.duration && (
                    <div className="pointer-events-none absolute right-2 bottom-2 flex items-center gap-1 rounded-md border border-white/15 bg-black/80 px-2 py-0.5 font-mono text-[10px] text-white">
                      <Clock className="h-3 w-3 text-[#00FF88]" />
                      {ep.duration}
                    </div>
                  )}
                </div>

                <div className="mt-2.5 flex-1">
                  <div className="text-sm font-semibold text-white">
                    {ep.episodeNumber ? `${ep.episodeNumber}. ` : ''}
                    {ep.title}
                  </div>
                  {ep.synopsis && (
                    <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-300">
                      {ep.synopsis}
                    </p>
                  )}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 pt-1">
                  {ep.isPublicStream && ep.streamUrl ? (
                    <a
                      href={buildDownloadUrl(ep.streamUrl, `${ep.title}.mp4`)}
                      download
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#8B5CF6]/45 bg-[#8B5CF6]/18 px-3 py-1.5 font-mono text-[10px] tracking-wider text-violet-200 uppercase active:scale-95"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Video
                    </a>
                  ) : (
                    <span className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-[#FFB800]/30 bg-[#FFB800]/10 px-2.5 py-1.5 font-mono text-[9px] tracking-wider text-[#FFB800] uppercase">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      Paid / DRM Stream (No Public File)
                    </span>
                  )}
                  {ep.posterUrl && (
                    <a
                      href={buildDownloadUrl(
                        ep.posterUrl,
                        `${ep.seasonTitle.toLowerCase().replace(/\s+/g, '-')}-ep${ep.episodeNumber || ep.id}.jpg`
                      )}
                      download
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/12 px-2.5 py-1.5 font-mono text-[10px] tracking-wider text-[#00F0FF] uppercase active:scale-95"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Still
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </SpatialGlassCard>
      )}

      {hasCatalogDetails && (
        <SpatialGlassCard className="p-5" accentColor="rgba(0, 255, 136, 0.14)">
          <div className="mb-3 flex items-center gap-2 font-mono text-xs tracking-widest text-[#00FF88] uppercase">
            <AudioLines className="h-4 w-4" />
            <span>SHOW DETAILS, AUDIO LANGUAGES, SUBTITLES &amp; CAST</span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {audioLanguages.length > 0 && (
              <div className="glass-subsurface rounded-2xl p-3">
                <div className="font-mono text-[10px] tracking-widest text-[#00FF88] uppercase">
                  AUDIO TRACKS ({audioLanguages.length})
                </div>
                <div className="mt-1.5 text-xs leading-relaxed text-slate-200">
                  {audioLanguages.join(' • ')}
                </div>
              </div>
            )}
            {subtitles.length > 0 && (
              <div className="glass-subsurface rounded-2xl p-3">
                <div className="font-mono text-[10px] tracking-widest text-[#00F0FF] uppercase">
                  SUBTITLES ({subtitles.length})
                </div>
                <div className="mt-1.5 text-xs leading-relaxed text-slate-200">
                  {subtitles.join(' • ')}
                </div>
              </div>
            )}
            {cast.length > 0 && (
              <div className="glass-subsurface rounded-2xl p-3">
                <div className="font-mono text-[10px] tracking-widest text-violet-300 uppercase">
                  CAST ({cast.length})
                </div>
                <div className="mt-1.5 text-xs leading-relaxed text-slate-200">
                  {cast.join(', ')}
                </div>
              </div>
            )}
            {(genres.length > 0 || contentAdvisory.length > 0) && (
              <div className="glass-subsurface rounded-2xl p-3">
                <div className="font-mono text-[10px] tracking-widest text-[#FFB800] uppercase">
                  GENRES &amp; ADVISORY
                </div>
                <div className="mt-1.5 text-xs leading-relaxed text-slate-200">
                  {[...genres, ...contentAdvisory].join(' • ')}
                </div>
              </div>
            )}
          </div>
        </SpatialGlassCard>
      )}

      {relatedItems.length > 0 && (
        <SpatialGlassCard className="p-5" accentColor="rgba(0, 240, 255, 0.14)">
          <div className="mb-3 flex items-center gap-2 font-mono text-xs tracking-widest text-[#00F0FF] uppercase">
            <Sparkles className="h-4 w-4" />
            <span>RELATED &amp; TRENDING TITLES ({relatedItems.length})</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {relatedItems.map((rel) => (
              <div
                key={rel.id}
                className="glass-subsurface flex flex-col overflow-hidden rounded-2xl p-2.5"
              >
                <div className="aspect-[3/4] overflow-hidden rounded-xl bg-black/50">
                  {rel.posterUrl ? (
                    <img
                      src={buildPreviewUrl(rel.posterUrl)}
                      alt={rel.title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <Film className="h-6 w-6 text-slate-600" />
                    </div>
                  )}
                </div>
                <div className="mt-2 truncate text-xs font-medium text-white" title={rel.title}>
                  {rel.title}
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  {rel.url && onScanUrl && (
                    <button
                      type="button"
                      onClick={() => onScanUrl(rel.url)}
                      className="flex-1 cursor-pointer rounded-lg border border-[#00F0FF]/35 bg-[#00F0FF]/12 px-2 py-1 font-mono text-[9px] text-[#00F0FF] uppercase active:scale-95"
                    >
                      Scan
                    </button>
                  )}
                  {rel.posterUrl && (
                    <a
                      href={buildDownloadUrl(rel.posterUrl, `${rel.title}.jpg`)}
                      download
                      className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 font-mono text-[9px] text-slate-200 uppercase hover:text-[#00FF88]"
                    >
                      Save
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </SpatialGlassCard>
      )}
    </div>
  );
}

export function AudioAssetCard({ item, probeMap = {}, preferredFormat = 'ALL' }) {
  const variants =
    item.variants && item.variants.length > 0 ? item.variants : [item];
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (!preferredFormat || preferredFormat === 'ALL') return;
    const matchIdx = variants.findIndex(
      (v) => (v.extension || '').toUpperCase() === preferredFormat
    );
    if (matchIdx !== -1) setSelectedIdx(matchIdx);
  }, [preferredFormat, item.id]);
  const active = variants[selectedIdx] || item;
  const probeMeta = probeMap[active.url];

  const [audioPlayStage, setAudioPlayStage] = useState({
    url: active.url,
    stage: 'proxy',
  });
  const currentAudioStage =
    audioPlayStage.url === active.url ? audioPlayStage.stage : 'proxy';
  const [durationState, setDurationState] = useState({
    url: active.url,
    duration: active.duration || item.duration || '',
  });
  const currentDuration =
    durationState.url === active.url
      ? durationState.duration
      : active.duration || item.duration || '';
  const sizeText = probeMeta?.byteSize
    ? formatBytes(probeMeta.byteSize)
    : active.declaredSize || '';
  const mimeLabel =
    probeMeta?.contentType ||
    active.mimeType ||
    active.extension?.toUpperCase() ||
    '';

  return (
    <SpatialGlassCard
      className="flex flex-col justify-between p-4"
      accentColor="rgba(0, 255, 136, 0.16)"
      radiusClass="rounded-[20px]"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="glass-subsurface flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#00FF88]">
              <AudioLines className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div
                className="truncate text-sm font-medium text-white"
                title={item.label || active.filename}
              >
                {item.label || active.filename}
              </div>
              <div className="truncate font-mono text-[11px] text-slate-400">
                {item.label ? active.filename : (item.sources || []).join(', ')}
              </div>
            </div>
          </div>
          {active.extension && (
            <span className="rounded-lg border border-[#00FF88]/25 bg-[#00FF88]/10 px-2 py-0.5 font-mono text-[10px] tracking-widest text-[#00FF88] uppercase">
              {active.extension}
            </span>
          )}
        </div>

        <TelemetryBadges
          period={currentDuration}
          quality={active.quality}
          sizeText={sizeText}
          mime={mimeLabel}
        />

        <VariantSelectorDropdown
          variants={variants}
          selectedIdx={selectedIdx}
          onSelect={setSelectedIdx}
          accentClass="focus:border-[#00FF88]/50"
        />

        <div className="glass-subsurface mt-3 rounded-2xl p-2">
          <audio
            key={active.url + currentAudioStage}
            controls
            preload="metadata"
            src={
              currentAudioStage === 'proxy'
                ? buildPreviewUrl(active.url)
                : active.url
            }
            onLoadedMetadata={(e) => {
              const formatted = formatDuration(e.currentTarget.duration);
              if (formatted) {
                setDurationState({ url: active.url, duration: formatted });
              }
            }}
            onError={() => {
              if (currentAudioStage === 'proxy') {
                setAudioPlayStage({ url: active.url, stage: 'direct' });
              }
            }}
            className="h-9 w-full"
          />
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <CopyUrlButton text={active.url} />
        <a
          href={buildDownloadUrl(active.url, active.filename)}
          download={active.filename}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/12 px-3 py-1.5 font-mono text-[11px] font-medium tracking-wider text-[#00FF88] uppercase transition-transform duration-150 hover:bg-[#00FF88]/22 active:scale-95"
        >
          <Download className="h-3.5 w-3.5" />
          Download Audio
        </a>
      </div>
    </SpatialGlassCard>
  );
}

export function IconsAndFontsSection({ report, probeMap = {} }) {
  const { icons = [], fonts = [], inlineSvgs = [] } = report?.assets || {};
  if (icons.length === 0 && fonts.length === 0 && inlineSvgs.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      {fonts.length > 0 && (
        <SpatialGlassCard className="p-5" accentColor="rgba(0, 240, 255, 0.16)">
          <div className="mb-3 flex items-center gap-2 font-mono text-xs tracking-widest text-[#00F0FF] uppercase">
            <Type className="h-4 w-4" />
            <span>EXTRACTED FONTS &amp; @FONT-FACE WEBTYPE ({fonts.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {fonts.map((font) => (
              <DocumentRow key={font.id} doc={font} probeMap={probeMap} />
            ))}
          </div>
        </SpatialGlassCard>
      )}

      {icons.length > 0 && (
        <SpatialGlassCard className="p-5" accentColor="rgba(0, 255, 136, 0.14)">
          <div className="mb-3 flex items-center gap-2 font-mono text-xs tracking-widest text-[#00FF88] uppercase">
            <Sparkles className="h-4 w-4" />
            <span>FAVICONS, TOUCH ICONS &amp; SPRITES ({icons.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {icons.map((icon) => {
              const probe = probeMap[icon.url];
              return (
                <div
                  key={icon.id}
                  className="glass-subsurface flex items-center justify-between gap-3 rounded-2xl p-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#040711] p-1">
                      <img
                        src={buildPreviewUrl(icon.url)}
                        alt={icon.label || icon.filename}
                        loading="lazy"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-white">
                        {icon.label || icon.filename}
                      </div>
                      <div className="truncate font-mono text-[10px] text-slate-400">
                        {icon.extension?.toUpperCase() || 'ICON'}
                        {probe?.byteSize ? ` • ${formatBytes(probe.byteSize)}` : ''}
                      </div>
                    </div>
                  </div>
                  <a
                    href={buildDownloadUrl(icon.url, icon.filename)}
                    download={icon.filename}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#00FF88]/35 bg-[#00FF88]/12 px-2.5 py-1.5 font-mono text-[10px] tracking-wider text-[#00FF88] uppercase active:scale-95"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Save
                  </a>
                </div>
              );
            })}
          </div>
        </SpatialGlassCard>
      )}

      {inlineSvgs.length > 0 && (
        <SpatialGlassCard className="p-5" accentColor="rgba(0, 240, 255, 0.14)">
          <div className="mb-3 flex items-center gap-2 font-mono text-xs tracking-widest text-[#00F0FF] uppercase">
            <Layers className="h-4 w-4" />
            <span>INLINE SVG VECTORS ({inlineSvgs.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {inlineSvgs.map((svg) => (
              <div
                key={svg.id}
                className="glass-subsurface flex items-center justify-between gap-3 rounded-2xl p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#040711] p-1">
                    {svg.markup && svg.markup.length < 30000 ? (
                      <img
                        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.markup)}`}
                        alt={svg.ariaLabel || svg.filename}
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <Layers className="h-4 w-4 text-[#00F0FF]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-white">
                      {svg.ariaLabel || svg.filename}
                    </div>
                    <div className="truncate font-mono text-[10px] text-slate-400">
                      {svg.viewBox || `${svg.width || '?'}×${svg.height || '?'}`} •{' '}
                      {formatBytes(svg.byteLength)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(svg.markup, svg.filename, 'image/svg+xml;charset=utf-8')
                  }
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/12 px-2.5 py-1.5 font-mono text-[10px] tracking-wider text-[#00F0FF] uppercase active:scale-95"
                >
                  <Download className="h-3.5 w-3.5" />
                  SVG
                </button>
              </div>
            ))}
          </div>
        </SpatialGlassCard>
      )}
    </div>
  );
}

export function PageContentSection({ report }) {
  const [showRawHtml, setShowRawHtml] = useState(false);
  const content = report?.pageContent;
  if (
    !content ||
    (!content.plainText &&
      !content.rawHtml &&
      (!content.headings || content.headings.length === 0))
  ) {
    return null;
  }

  const markdownDump = [
    `# ${report.metadata?.title || report.targetUrl}`,
    '',
    ...(content.headings || []).map((h) => `## [${h.level.toUpperCase()}] ${h.text}`),
    '',
    content.plainText || (content.paragraphs || []).join('\n\n'),
  ].join('\n');

  return (
    <SpatialGlassCard className="p-5" accentColor="rgba(0, 240, 255, 0.14)">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-[#00F0FF]" />
          <span className="font-mono text-xs font-medium tracking-wider text-[#00F0FF] uppercase">
            PAGE TEXT &amp; CONTENT DETAILS ({content.wordCount} WORDS •{' '}
            {content.headings?.length || 0} HEADINGS)
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {content.rawHtml && (
            <>
              <button
                type="button"
                onClick={() => setShowRawHtml((v) => !v)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[10px] tracking-widest uppercase active:scale-95 ${
                  showRawHtml
                    ? 'border-[#8B5CF6]/55 bg-[#8B5CF6]/20 text-violet-200'
                    : 'border-white/15 bg-white/5 text-slate-200 hover:border-white/30'
                }`}
              >
                <FileCode2 className="h-3.5 w-3.5" />
                {showRawHtml ? 'View Readable Text' : 'Inspect Raw HTML'}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    content.rawHtml,
                    'page-source.html',
                    'text/html;charset=utf-8'
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#8B5CF6]/45 bg-[#8B5CF6]/15 px-3 py-1.5 font-mono text-[10px] tracking-widest text-violet-200 uppercase active:scale-95"
              >
                <Download className="h-3.5 w-3.5" />
                Save HTML
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() =>
              downloadTextFile(
                content.plainText || '',
                'page-content.txt',
                'text/plain;charset=utf-8'
              )
            }
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/12 px-3 py-1.5 font-mono text-[10px] tracking-widest text-[#00F0FF] uppercase active:scale-95"
          >
            <Download className="h-3.5 w-3.5" />
            Save TXT
          </button>
          <button
            type="button"
            onClick={() =>
              downloadTextFile(
                markdownDump,
                'page-content.md',
                'text/markdown;charset=utf-8'
              )
            }
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-widest text-slate-200 uppercase active:scale-95"
          >
            <Download className="h-3.5 w-3.5" />
            Save MD
          </button>
        </div>
      </div>

      {!showRawHtml && content.headings?.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {content.headings.slice(0, 30).map((h, i) => (
            <span
              key={i}
              className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-300"
            >
              <strong className="text-[#00F0FF]">{h.level.toUpperCase()}</strong>{' '}
              {h.text}
            </span>
          ))}
        </div>
      )}

      {showRawHtml && content.rawHtml ? (
        <pre className="glass-subsurface max-h-96 overflow-auto whitespace-pre-wrap rounded-2xl p-4 font-mono text-[11px] leading-relaxed text-violet-100">
          {content.rawHtml.slice(0, 60000)}
          {content.rawHtml.length > 60000
            ? '\n\n... [Preview truncated at 60,000 characters — click Save HTML for complete page source]'
            : ''}
        </pre>
      ) : (
        <pre className="glass-subsurface max-h-80 overflow-auto whitespace-pre-wrap rounded-2xl p-4 font-sans text-xs leading-relaxed text-slate-200">
          {(content.plainText || '').slice(0, 40000)}
          {(content.plainText || '').length > 40000
            ? '\n\n... [Preview truncated at 40,000 characters — click Save TXT or Save MD for full text]'
            : ''}
        </pre>
      )}
    </SpatialGlassCard>
  );
}

function DocumentRow({ doc, probeMap }) {
  const variants =
    doc.variants && doc.variants.length > 0 ? doc.variants : [doc];
  const [selectedIdx, setSelectedIdx] = useState(0);
  const active = variants[selectedIdx] || doc;
  const probe = probeMap[active.url];

  return (
    <div className="glass-subsurface flex flex-col gap-2 rounded-2xl px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-white">
            {active.filename}
          </div>
          <div className="truncate font-mono text-[11px] text-slate-400">
            {probe?.byteSize ? `${formatBytes(probe.byteSize)} • ` : ''}
            {probe?.contentType ||
              active.mimeType ||
              active.extension?.toUpperCase() ||
              ''}{' '}
            {doc.label ? `• ${doc.label}` : ''}
          </div>
        </div>
        <a
          href={buildDownloadUrl(active.url, active.filename)}
          download={active.filename}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/12 px-3 py-1.5 font-mono text-[10px] tracking-wider text-[#00F0FF] uppercase active:scale-95"
        >
          <Download className="h-3.5 w-3.5" />
          Save
        </a>
      </div>
      {variants.length > 1 && (
        <VariantSelectorDropdown
          variants={variants}
          selectedIdx={selectedIdx}
          onSelect={setSelectedIdx}
        />
      )}
    </div>
  );
}

export function DataAndTablesSection({ report, probeMap = {} }) {
  const {
    documents = [],
    tables = [],
    inlineSvgs = [],
    embeds = [],
    sourceAssets = [],
    links = [],
  } = report.assets || {};
  const {
    jsonLd = [],
    embeddedJson = [],
    openGraph = {},
    twitter = {},
    allMeta = [],
  } = report.metadata || {};

  return (
    <div className="space-y-4">
      {/* Direct text preview when target URL was JSON/CSV/XML/Text */}
      {report.directPreview && (
        <SpatialGlassCard className="p-5" accentColor="rgba(255, 184, 0, 0.16)">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs tracking-widest text-[#FFB800] uppercase">
              RAW DATA PREVIEW ({report.telemetry.contentType})
            </span>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  report.directPreview,
                  report.metadata.title || 'data.txt',
                  report.telemetry.contentType
                )
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FFB800]/35 bg-[#FFB800]/12 px-3 py-1.5 font-mono text-[10px] tracking-widest text-[#FFB800] uppercase active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
              Save Preview
            </button>
          </div>
          <pre className="glass-subsurface max-h-96 overflow-auto rounded-2xl p-4 font-mono text-xs leading-relaxed text-slate-200">
            {report.directPreview}
          </pre>
        </SpatialGlassCard>
      )}

      {/* Extracted HTML Tables (all extracted rows shown) */}
      {tables.map((tbl) => (
        <SpatialGlassCard key={tbl.id} className="p-5" accentColor="rgba(255, 184, 0, 0.14)">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TableIcon className="h-4 w-4 text-[#FFB800]" />
              <span className="font-mono text-xs font-medium tracking-wider text-white uppercase">
                {tbl.caption}
              </span>
              <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                {tbl.rowCount} ROWS
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(tableToCsv(tbl), `${tbl.id}.csv`, 'text/csv;charset=utf-8')
                }
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#FFB800]/35 bg-[#FFB800]/12 px-3 py-1.5 font-mono text-[10px] tracking-widest text-[#FFB800] uppercase active:scale-95"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    JSON.stringify(tbl, null, 2),
                    `${tbl.id}.json`,
                    'application/json'
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-widest text-slate-200 uppercase active:scale-95"
              >
                <Download className="h-3.5 w-3.5" />
                JSON
              </button>
            </div>
          </div>

          <div className="glass-subsurface max-h-96 overflow-auto rounded-2xl">
            <table className="w-full border-collapse text-left text-xs">
              {tbl.headers.length > 0 && (
                <thead className="sticky top-0 bg-[#080C16] font-mono text-[10px] tracking-wider text-[#00F0FF] uppercase">
                  <tr>
                    {tbl.headers.map((h, i) => (
                      <th key={i} className="border-b border-white/10 px-3 py-2.5">
                        {h || `Col ${i + 1}`}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody className="divide-y divide-white/5 text-slate-200">
                {tbl.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-white/[0.03]">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-2">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SpatialGlassCard>
      ))}

      {/* Inline SVG Vectors */}
      {inlineSvgs.length > 0 && (
        <SpatialGlassCard className="p-5" accentColor="rgba(0, 240, 255, 0.14)">
          <div className="mb-3 flex items-center gap-2 font-mono text-xs tracking-widest text-[#00F0FF] uppercase">
            <Layers className="h-4 w-4" />
            <span>INLINE SVG VECTORS ({inlineSvgs.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {inlineSvgs.map((svg) => (
              <div
                key={svg.id}
                className="glass-subsurface flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-white">
                    {svg.ariaLabel || svg.filename}
                  </div>
                  <div className="truncate font-mono text-[11px] text-slate-400">
                    {svg.viewBox || `${svg.width || '?'}×${svg.height || '?'}`} •{' '}
                    {formatBytes(svg.byteLength)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(svg.markup, svg.filename, 'image/svg+xml;charset=utf-8')
                  }
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/12 px-3 py-1.5 font-mono text-[10px] tracking-wider text-[#00F0FF] uppercase active:scale-95"
                >
                  <Download className="h-3.5 w-3.5" />
                  SVG
                </button>
              </div>
            ))}
          </div>
        </SpatialGlassCard>
      )}

      {/* Downloadable Documents & Feeds */}
      {documents.length > 0 && (
        <SpatialGlassCard className="p-5" accentColor="rgba(0, 240, 255, 0.14)">
          <div className="mb-3 flex items-center gap-2 font-mono text-xs tracking-widest text-[#00F0FF] uppercase">
            <FileText className="h-4 w-4" />
            <span>DOCUMENTS, FEEDS &amp; DATA FILES ({documents.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {documents.map((doc) => (
              <DocumentRow key={doc.id} doc={doc} probeMap={probeMap} />
            ))}
          </div>
        </SpatialGlassCard>
      )}

      {/* Embedded Frames */}
      {embeds.length > 0 && (
        <SpatialGlassCard className="p-5" accentColor="rgba(139, 92, 246, 0.15)">
          <div className="mb-3 font-mono text-xs tracking-widest text-[#8B5CF6] uppercase">
            EMBEDDED FRAMES &amp; OBJECTS ({embeds.length})
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {embeds.map((emb) => (
              <div
                key={emb.id}
                className="glass-subsurface flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-white">
                    {emb.title || `<${emb.tag}>`}
                  </div>
                  <div className="truncate font-mono text-[11px] text-slate-400">
                    {emb.width && emb.height ? `${emb.width}×${emb.height} • ` : ''}
                    {emb.url}
                  </div>
                </div>
                <a
                  href={emb.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 font-mono text-[10px] text-slate-200 uppercase hover:text-[#00F0FF]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open
                </a>
              </div>
            ))}
          </div>
        </SpatialGlassCard>
      )}

      {/* All Meta Tags + OpenGraph / Twitter / JSON-LD */}
      {(allMeta.length > 0 ||
        jsonLd.length > 0 ||
        embeddedJson.length > 0 ||
        Object.keys(openGraph).length > 0 ||
        Object.keys(twitter).length > 0) && (
        <SpatialGlassCard className="p-5" accentColor="rgba(139, 92, 246, 0.15)">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-mono text-xs tracking-widest text-[#8B5CF6] uppercase">
              <Tag className="h-4 w-4" />
              FULL METADATA ({allMeta.length} META TAGS • {jsonLd.length} JSON-LD • {embeddedJson.length} SCRIPT JSON)
            </span>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  JSON.stringify({ allMeta, openGraph, twitter, jsonLd, embeddedJson }, null, 2),
                  'metadata.json',
                  'application/json'
                )
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-3 py-1.5 font-mono text-[10px] tracking-widest text-violet-200 uppercase active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
              Download Metadata JSON
            </button>
          </div>
          <pre className="glass-subsurface max-h-80 overflow-auto rounded-2xl p-4 font-mono text-xs text-slate-200">
            {JSON.stringify(
              { allMeta, openGraph, twitter, jsonLd, embeddedJson },
              null,
              2
            ).slice(0, 50000)}
          </pre>
        </SpatialGlassCard>
      )}

      {/* Public Stylesheets & Scripts */}
      {sourceAssets.length > 0 && (
        <SpatialGlassCard className="p-5" accentColor="rgba(0, 255, 136, 0.14)">
          <div className="mb-3 flex items-center gap-2 font-mono text-xs tracking-widest text-[#00FF88] uppercase">
            <Code2 className="h-4 w-4" />
            <span>PUBLIC STYLESHEETS &amp; SCRIPTS ({sourceAssets.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {sourceAssets.map((src) => {
              const probe = probeMap[src.url];
              return (
                <div
                  key={src.id}
                  className="glass-subsurface flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-white">
                      {src.filename}
                    </div>
                    <div className="truncate font-mono text-[11px] text-slate-400">
                      {probe?.byteSize ? `${formatBytes(probe.byteSize)} • ` : ''}
                      {src.mimeType || src.extension} • {src.url}
                    </div>
                  </div>
                  <a
                    href={buildDownloadUrl(src.url, src.filename)}
                    download={src.filename}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#00FF88]/35 bg-[#00FF88]/12 px-3 py-1.5 font-mono text-[10px] tracking-wider text-[#00FF88] uppercase active:scale-95"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Save
                  </a>
                </div>
              );
            })}
          </div>
        </SpatialGlassCard>
      )}

      {/* All Page Links */}
      {links.length > 0 && (
        <SpatialGlassCard className="p-5" interactive={false}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs tracking-widest text-slate-300 uppercase">
              DISCOVERED HYPERLINKS ({links.length})
            </span>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  JSON.stringify(links, null, 2),
                  'links.json',
                  'application/json'
                )
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-widest text-slate-200 uppercase active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
              Export Links JSON
            </button>
          </div>
          <div className="glass-subsurface max-h-96 divide-y divide-white/5 overflow-auto rounded-2xl">
            {links.map((link) => (
              <div
                key={link.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-200">{link.text}</div>
                  <div className="truncate font-mono text-[11px] text-slate-400">
                    {link.url}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 uppercase">
                    {link.isExternal ? 'EXT' : 'INT'}
                  </span>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:text-[#00F0FF]"
                    title="Open link"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </SpatialGlassCard>
      )}
    </div>
  );
}
