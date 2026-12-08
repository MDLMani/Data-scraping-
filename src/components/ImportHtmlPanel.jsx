import { useRef, useState } from 'react';
import { CheckCircle2, FileCode2, Sparkles, Upload, X } from 'lucide-react';
import SpatialGlassCard from './SpatialGlassCard.jsx';
import { formatBytes } from '../utils/exportUtils.js';

/**
 * Panel for inspecting an uploaded .html file or pasted HTML source
 * without needing server-side remote fetching.
 */
export default function ImportHtmlPanel({
  defaultBaseUrl,
  loading,
  onExtractHtml,
  onClose,
}) {
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl || 'https://example.com/');
  const [htmlText, setHtmlText] = useState('');
  const [uploadedFile, setUploadedFile] = useState(null);
  const uploadedContentRef = useRef('');

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    uploadedContentRef.current = text;
    setUploadedFile({ name: file.name, size: file.size });
    // Keep textarea responsive for huge saved HTML files
    if (text.length <= 100_000) {
      setHtmlText(text);
    } else {
      setHtmlText('');
    }
  };

  const hasContent = Boolean(uploadedFile || htmlText.trim());

  const handleSubmit = (e) => {
    e.preventDefault();
    const payload = htmlText.trim() ? htmlText : uploadedContentRef.current;
    if (!payload || !payload.trim()) return;
    onExtractHtml(payload, baseUrl);
  };

  return (
    <SpatialGlassCard
      className="p-5"
      accentColor="rgba(139, 92, 246, 0.18)"
      radiusClass="rounded-[24px]"
      interactive={false}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="glass-subsurface flex h-8 w-8 items-center justify-center rounded-xl text-[#8B5CF6]">
            <FileCode2 className="h-4 w-4" />
          </div>
          <div>
            <div className="font-mono text-[10px] tracking-widest text-[#8B5CF6] uppercase">
              LOCAL HTML / SAVED PAGE EXTRACTOR
            </div>
            <p className="text-xs text-slate-300">
              Upload a saved <code>.html</code> file or paste HTML source to extract all images,
              videos, audio, tables, and download links.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close import HTML panel"
          className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:border-white/30 hover:text-white active:scale-95"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="glass-subsurface rounded-2xl px-3.5 py-2.5">
            <label className="block font-mono text-[10px] tracking-widest text-slate-400 uppercase">
              ORIGIN BASE URL (FOR RELATIVE LINKS)
            </label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://example.com/page"
              className="mt-1 w-full bg-transparent font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <label className="glass-subsurface flex cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 transition-colors hover:border-[#8B5CF6]/50">
            <div className="min-w-0">
              <div className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">
                UPLOAD .HTML / .HTM FILE (UP TO 15 MB)
              </div>
              <div className="mt-1 truncate font-mono text-xs text-slate-200">
                {uploadedFile
                  ? `${uploadedFile.name} (${formatBytes(uploadedFile.size)})`
                  : 'Choose saved webpage file...'}
              </div>
            </div>
            <Upload className="h-4 w-4 shrink-0 text-[#8B5CF6]" />
            <input
              type="file"
              accept=".html,.htm,.xhtml,text/html"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
        </div>

        {uploadedFile && !htmlText && (
          <div className="flex items-center justify-between rounded-2xl border border-[#00FF88]/30 bg-[#00FF88]/10 px-4 py-2.5 font-mono text-xs text-[#00FF88]">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              Loaded {uploadedFile.name} ({formatBytes(uploadedFile.size)}) into memory — ready
              to extract.
            </span>
            <button
              type="button"
              onClick={() => {
                uploadedContentRef.current = '';
                setUploadedFile(null);
              }}
              className="cursor-pointer text-[10px] underline"
            >
              Clear
            </button>
          </div>
        )}

        <div className="glass-subsurface rounded-2xl p-3">
          <textarea
            rows={5}
            value={htmlText}
            onChange={(e) => setHtmlText(e.target.value)}
            placeholder="Or paste raw HTML source here (e.g. View Page Source / OuterHTML)..."
            className="w-full resize-y bg-transparent font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="submit"
            disabled={loading || !hasContent}
            className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-[#8B5CF6]/50 bg-[#8B5CF6]/18 px-5 py-2.5 font-mono text-xs font-semibold tracking-[0.16em] text-violet-200 uppercase transition-transform duration-150 hover:bg-[#8B5CF6]/28 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? 'PARSING...' : 'EXTRACT FROM HTML'}
          </button>
        </div>
      </form>
    </SpatialGlassCard>
  );
}
