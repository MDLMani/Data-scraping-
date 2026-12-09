import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDirectAssetReport,
  extractCssAssets,
  extractPublicAssets,
  parseStreamManifest,
} from '../server/extractor.js';

const SAMPLE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Voyager Public Archive</title>
  <meta name="description" content="Public telemetry archive page" />
  <meta name="robots" content="index,follow" />
  <meta property="og:title" content="Voyager OG" />
  <meta property="og:image" content="https://cdn.example.org/og-cover.jpg" />
  <meta name="twitter:image" content="/assets/tw-card.png" />
  <link rel="canonical" href="https://example.org/voyager" />
  <link rel="icon" href="/favicon.ico" />
  <link rel="stylesheet" href="/styles/main.css" />
  <link rel="alternate" type="application/rss+xml" title="Updates" href="/feed.xml" />
  <script type="application/ld+json">
    {"@context":"https://schema.org","@type":"VideoObject","name":"Voyager Trailer","contentUrl":"/media/trailer-hd.mp4","duration":"PT2M35S","width":1920,"height":1080,"contentSize":"18 MB"}
  </script>
  <style>
    .hero { background-image: url('/images/nebula.webp'); }
  </style>
</head>
<body>
  <img src="/images/probe.png" data-src="/images/probe-lazy.jpg" srcset="/images/probe-2x.png 2x" alt="Probe Diagram" />
  <div style="background-image: url('/images/inline-bg.png')"></div>
  <svg viewBox="0 0 24 24" aria-label="Telemetry Icon"><circle cx="12" cy="12" r="10"/></svg>
  <iframe src="https://player.example.org/embed/123" title="Embedded Player" width="640" height="360"></iframe>
  <img src="data:image/png;base64,AAAA" alt="Inline Data URI" />
  <picture>
    <source srcset="/images/space.avif 1x" type="image/avif" />
  </picture>
  <video poster="/images/vid-poster.jpg" controls>
    <source src="/media/launch.mp4" type="video/mp4" />
  </video>
  <video src="https://stream.example.org/live.m3u8"></video>
  <audio controls>
    <source src="/audio/golden-record.mp3" type="audio/mpeg" />
  </audio>
  <a href="/docs/mission-report.pdf">Mission Report PDF</a>
  <a href="/data/telemetry.csv">Telemetry CSV</a>
  <a href="https://other.example.net/article">External Article</a>
  <table>
    <caption>Instruments</caption>
    <thead><tr><th>Sensor</th><th>Status</th></tr></thead>
    <tbody>
      <tr><td>Magnetometer</td><td>Nominal</td></tr>
      <tr><td>Plasma Wave</td><td>Active</td></tr>
    </tbody>
  </table>
  <script type="application/json" id="__NEXT_DATA__">
    {"props":{"media":"https://cdn.example.org/next-clip.mp4"}}
  </script>
  <noscript><img src="/images/noscript-banner.jpg" alt="Fallback Banner" /></noscript>
  <h1>Mission Overview</h1>
  <p>Voyager telemetry archive provides public science datasets and imagery.</p>
  <script src="/scripts/app.js"></script>
</body>
</html>`;

test('extractPublicAssets parses metadata, media, tables, and documents accurately', () => {
  const report = extractPublicAssets(SAMPLE_HTML, 'https://example.org/voyager', {
    status: 200,
    contentType: 'text/html',
    byteLength: Buffer.byteLength(SAMPLE_HTML),
    fetchMs: 42,
  });

  assert.equal(report.metadata.title, 'Voyager Public Archive');
  assert.equal(report.metadata.robots, 'index,follow');
  assert.equal(report.metadata.jsonLd.length, 1);
  assert.equal(report.metadata.jsonLd[0].name, 'Voyager Trailer');
  assert.ok(report.metadata.allMeta.length >= 5);

  const allImgUrls = report.assets.images.flatMap((i) =>
    (i.variants || [i]).map((v) => v.url)
  );
  assert.ok(allImgUrls.includes('https://example.org/images/probe.png'));
  assert.ok(allImgUrls.includes('https://example.org/images/probe-lazy.jpg'));
  assert.ok(allImgUrls.includes('https://example.org/images/inline-bg.png'));
  assert.ok(allImgUrls.includes('https://example.org/images/probe-2x.png'));
  assert.ok(allImgUrls.includes('https://example.org/images/space.avif'));
  assert.ok(allImgUrls.includes('https://cdn.example.org/og-cover.jpg'));
  assert.ok(allImgUrls.includes('https://example.org/assets/tw-card.png'));
  assert.ok(allImgUrls.includes('https://example.org/images/nebula.webp'));
  assert.ok(allImgUrls.includes('https://example.org/images/vid-poster.jpg'));
  // probe.png and probe-2x.png group together, with 2x ranked first
  const probeGroup = report.assets.images.find((i) =>
    i.variants?.some((v) => v.url.endsWith('probe.png'))
  );
  assert.ok(probeGroup);
  assert.equal(probeGroup.variants.length, 2);
  assert.equal(probeGroup.url, 'https://example.org/images/probe-2x.png');
  // data: URIs should not be routed through proxy extraction
  assert.equal(allImgUrls.some((u) => u.startsWith('data:')), false);

  assert.equal(report.assets.inlineSvgs.length, 1);
  assert.equal(report.assets.embeds.length, 1);
  assert.equal(report.assets.videos.length, 4);
  const trailer = report.assets.videos.find((v) => v.url.endsWith('trailer-hd.mp4'));
  assert.ok(trailer);
  assert.equal(trailer.duration, '02:35');
  assert.equal(trailer.quality, '1080p FHD');
  assert.equal(trailer.declaredSize, '18 MB');
  const mp4 = report.assets.videos.find((v) => v.url.endsWith('launch.mp4'));
  const m3u8 = report.assets.videos.find((v) => v.url.endsWith('live.m3u8'));
  assert.ok(mp4);
  assert.equal(mp4.isStreamManifest, false);
  assert.ok(m3u8);
  assert.equal(m3u8.isStreamManifest, true);

  assert.equal(report.assets.audio.length, 1);
  assert.equal(
    report.assets.audio[0].url,
    'https://example.org/audio/golden-record.mp3'
  );

  const docUrls = report.assets.documents.map((d) => d.url);
  assert.ok(docUrls.includes('https://example.org/docs/mission-report.pdf'));
  assert.ok(docUrls.includes('https://example.org/data/telemetry.csv'));
  assert.ok(docUrls.includes('https://example.org/feed.xml'));

  assert.equal(report.assets.tables.length, 1);
  assert.deepEqual(report.assets.tables[0].headers, ['Sensor', 'Status']);
  assert.equal(report.assets.tables[0].rowCount, 2);

  assert.equal(report.assets.sourceAssets.length, 2);
  const allImgUrlsFinal = report.assets.images.flatMap((i) =>
    (i.variants || [i]).map((v) => v.url)
  );
  assert.ok(allImgUrlsFinal.includes('https://example.org/images/noscript-banner.jpg'));
  assert.ok(
    report.assets.videos.some((v) => v.url === 'https://cdn.example.org/next-clip.mp4')
  );
  assert.equal(report.metadata.embeddedJson.length, 1);
  assert.equal(report.pageContent.headings[0].text, 'Mission Overview');
  assert.ok(report.pageContent.wordCount > 5);
});

test('buildDirectAssetReport classifies direct media and document URLs', () => {
  const imgReport = buildDirectAssetReport('https://example.org/photo.webp', {
    contentType: 'image/webp',
    byteLength: 1024,
  });
  assert.equal(imgReport.mode, 'direct-resource');
  assert.equal(imgReport.assets.images.length, 1);

  const audioReport = buildDirectAssetReport('https://example.org/track.mp3', {
    contentType: 'audio/mpeg',
    byteLength: 2048,
  });
  assert.equal(audioReport.assets.audio.length, 1);
});

test('extractPublicAssets coerces nested JSON-LD / __NEXT_DATA__ objects into safe strings and numbers', () => {
  const complexHtml = `<!doctype html><html><head><title>Complex</title></head><body>
    <script type="application/json" id="__NEXT_DATA__">
      {
        "@type": "VideoObject",
        "contentUrl": "https://cdn.example.org/movie.mp4",
        "caption": { "plainText": "Trailer Caption" },
        "encodingFormat": ["video/mp4"],
        "width": { "value": 1920 },
        "height": { "value": 1080 },
        "padding": "${'x'.repeat(70000)}"
      }
    </script>
  </body></html>`;

  const report = extractPublicAssets(complexHtml, 'https://example.org/complex');
  assert.equal(report.assets.videos.length, 1);
  assert.equal(typeof report.assets.videos[0].label, 'string');
  assert.equal(report.assets.videos[0].label, 'Trailer Caption');
  assert.equal(typeof report.assets.videos[0].mimeType, 'string');
  assert.equal(report.assets.videos[0].mimeType, 'video/mp4');
  assert.equal(report.assets.videos[0].width, 1920);
  assert.equal(report.assets.videos[0].height, 1080);
  assert.equal(report.metadata.embeddedJson[0].truncated, true);
});

test('parseStreamManifest parses unencrypted HLS variants and duration, and flags DRM keys', () => {
  const master = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720
720p/playlist.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5200000,RESOLUTION=1920x1080
1080p/playlist.m3u8`;
  const parsedMaster = parseStreamManifest(master, 'https://cdn.example.org/video/master.m3u8');
  assert.equal(parsedMaster.encrypted, false);
  assert.equal(parsedMaster.variants.length, 2);
  assert.equal(parsedMaster.variants[1].quality, '1080p FHD');
  assert.equal(parsedMaster.variants[1].url, 'https://cdn.example.org/video/1080p/playlist.m3u8');

  const media = `#EXTM3U
#EXTINF:10.0,
seg1.ts
#EXTINF:15.5,
seg2.ts`;
  const parsedMedia = parseStreamManifest(media, 'https://cdn.example.org/video/720p/playlist.m3u8');
  assert.equal(parsedMedia.encrypted, false);
  assert.equal(parsedMedia.segmentCount, 2);
  assert.equal(parsedMedia.duration, '00:26');

  const encryptedHls = `#EXTM3U
#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key"
#EXTINF:6.0,
seg1.ts`;
  const parsedEnc = parseStreamManifest(encryptedHls, 'https://cdn.example.org/drm/master.m3u8');
  assert.equal(parsedEnc.encrypted, true);
  assert.equal(parsedEnc.variants.length, 0);
});

test('extractPublicAssets groups duplicate format/quality variants for images and videos without skipping', () => {
  const html = `<!doctype html><html><body>
    <img src="https://cdn.example.org/assets/logo.png" />
    <img src="https://cdn.example.org/assets/logo.svg" />
    <img src="https://cdn.example.org/assets/250px-diagram.png" srcset="https://cdn.example.org/assets/960px-diagram.png 2x" />
    <video>
      <source src="https://cdn.example.org/media/clip_480p.mp4" type="video/mp4" />
      <source src="https://cdn.example.org/media/clip_1080p.mp4" type="video/mp4" />
      <source src="https://cdn.example.org/media/clip_720p.mp4" type="video/mp4" />
      <source src="https://cdn.example.org/media/clip.m3u8" type="application/vnd.apple.mpegurl" />
    </video>
  </body></html>`;

  const report = extractPublicAssets(html, 'https://example.org/');
  assert.equal(report.assets.images.length, 2);
  const logo = report.assets.images.find((i) => i.filename.startsWith('logo'));
  assert.equal(logo.variants.length, 2);
  assert.equal(logo.extension, 'svg');
  assert.deepEqual(logo.availableFormats, ['SVG', 'PNG']);

  assert.equal(report.assets.videos.length, 1);
  assert.equal(report.assets.videos[0].variants.length, 4);
  assert.equal(report.assets.videos[0].quality, '1080p FHD');
  assert.deepEqual(
    report.assets.videos[0].variants.map((v) => v.quality),
    ['1080p FHD', '720p HD', '480p SD', '']
  );
});

test('extractPublicAssets builds formatCatalog across AEP, JSON, SVG, EPS, PSD, GIF, MP4, and PNG', () => {
  const html = `<!doctype html><html><body>
    <a href="/files/icon.aep">AEP</a>
    <a href="/files/icon.json">JSON</a>
    <a href="/files/icon.svg">SVG</a>
    <a href="/files/icon.eps">EPS</a>
    <a href="/files/icon.psd">PSD</a>
    <a href="/files/icon.gif">GIF</a>
    <a href="/files/icon.mp4">MP4</a>
    <a href="/files/icon.png">PNG</a>
  </body></html>`;

  const report = extractPublicAssets(html, 'https://example.org/');
  const formats = new Map(report.formatCatalog.map((f) => [f.format, f]));
  for (const fmt of ['AEP', 'JSON', 'SVG', 'EPS', 'PSD']) {
    assert.equal(formats.get(fmt)?.tier, 'source');
    assert.equal(formats.get(fmt)?.count, 1);
  }
  for (const fmt of ['GIF', 'MP4', 'PNG']) {
    assert.equal(formats.get(fmt)?.tier, 'media');
    assert.equal(formats.get(fmt)?.count, 1);
  }
});

test('extractPublicAssets captures escaped script URLs, JSON media keys, extensionless CSS bg, and data-URI images', () => {
  const longBase64 = 'A'.repeat(80);
  const html = `<!doctype html><html><body>
    <img src="data:image/webp;base64,${longBase64}" alt="Inline WebP" />
    <img src="data:image/png;base64,AAAA" alt="Tiny spacer" />
    <img data-lazy="https://cdn.example.org/photo.avif" alt="Lazy AVIF" />
    <div style="background-image: url('https://cdn.example.org/image/998877')"></div>
    <script>
      var cfg = { "img": "https:\\/\\/cdn.example.org\\/escaped.webp", "vid": "https:\\/\\/cdn.example.org\\/vid.webm" };
    </script>
    <script type="application/json">
      { "webpUrl": "https://cdn.example.org/card.webp", "audioUrl": "https://cdn.example.org/theme.ogg" }
    </script>
  </body></html>`;

  const report = extractPublicAssets(html, 'https://example.org/');
  const allImgs = report.assets.images.flatMap((i) => (i.variants || [i]).map((v) => v.url));
  assert.ok(allImgs.some((u) => u.startsWith('data:image/webp;base64,')));
  assert.equal(allImgs.some((u) => u.startsWith('data:image/png;base64,')), false);
  assert.ok(allImgs.includes('https://cdn.example.org/photo.avif'));
  assert.ok(allImgs.includes('https://cdn.example.org/image/998877'));
  assert.ok(allImgs.includes('https://cdn.example.org/escaped.webp'));
  assert.ok(allImgs.includes('https://cdn.example.org/card.webp'));

  assert.ok(report.assets.videos.some((v) => v.url === 'https://cdn.example.org/vid.webm'));
  assert.ok(report.assets.audio.some((a) => a.url === 'https://cdn.example.org/theme.ogg'));
});

test('extractPublicAssets captures lazy video attributes, snake_case quality URLs, and video iframe embeds', () => {
  const html = `<!doctype html><html><body>
    <video data-video-src="https://cdn.example.org/hero.mp4" data-poster="https://cdn.example.org/poster.jpg"></video>
    <div data-mp4="https://cdn.example.org/clip_720p.mp4"></div>
    <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Embedded Demo"></iframe>
    <script type="application/json">
      { "hd_url": "https://cdn.example.org/stream_hd.mp4", "sd_url": "https://cdn.example.org/stream_sd.mp4" }
    </script>
  </body></html>`;

  const report = extractPublicAssets(html, 'https://example.org/');
  const allVidUrls = report.assets.videos.flatMap((v) => (v.variants || [v]).map((o) => o.url));
  assert.ok(allVidUrls.includes('https://cdn.example.org/hero.mp4'));
  assert.ok(allVidUrls.includes('https://cdn.example.org/clip_720p.mp4'));
  assert.ok(allVidUrls.includes('https://cdn.example.org/stream_hd.mp4'));
  assert.ok(allVidUrls.includes('https://cdn.example.org/stream_sd.mp4'));
  assert.equal(report.assets.videoEmbeds.length, 1);
  assert.equal(report.assets.videoEmbeds[0].title, 'Embedded Demo');
});

test('extractPublicAssets preserves 14 distinct query-param videos, merges resized duplicate images, and extracts website captions', () => {
  const videoTags = Array.from({ length: 14 }, (_, i) => {
    const id = i + 1;
    return `<video title="Episode ${id}"><source src="https://cdn.example.org/watch?id=${id}&quality=1080p" type="video/mp4" label="1080p"/><source src="https://cdn.example.org/watch?id=${id}&quality=480p" type="video/mp4" label="480p"/></video>`;
  }).join('\n');

  const html = `<!doctype html><html><body>
    ${videoTags}
    <figure>
      <img src="https://cdn.example.org/300x200/banner.jpg" />
      <img src="https://cdn.example.org/1200x800/banner.jpg" />
      <figcaption>Official Spacecraft Launch Banner</figcaption>
    </figure>
    <img src="https://example.org/_next/image?url=%2Fhero.png&w=400&q=75" alt="Hero Shot" />
    <img src="https://example.org/_next/image?url=%2Fhero.png&w=1200&q=80" alt="Hero Shot" />
    <img src="https://example.org/_next/image?url=%2Fother.png&w=400&q=75" alt="Other Shot" />
    <img src="https://upload.wikimedia.org/wikipedia/commons/8/87/Voyager.jpg" alt="Voyager" />
    <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/8/87/Voyager.jpg/250px-Voyager.jpg" alt="Voyager" />
    <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/8/87/Voyager.jpg/500px-Voyager.jpg" alt="Voyager" />
    <script>
      jwplayer("p").setup({ sources: [{ file: "https://cdn.example.org/stream/live?token=abc", type: "video/mp4", label: "720p" }] });
    </script>
  </body></html>`;

  const report = extractPublicAssets(html, 'https://example.org/');
  // All 14 query-param videos + 1 JWPlayer stream = 15 distinct video cards (not collapsed into 1!)
  assert.equal(report.assets.videos.length, 15);
  assert.equal(report.assets.videos[0].variants.length, 2);
  assert.equal(report.assets.videos[0].label, 'Episode 1');

  // Resized /300x200/ + /1200x800/, /_next/image?url=/hero.png, and Wikimedia /thumb/ + original merge into 1 card each
  assert.equal(report.assets.images.length, 4);
  const voyager = report.assets.images.find((i) => i.filename.includes('Voyager.jpg'));
  assert.ok(voyager);
  assert.equal(voyager.variants.length, 3);
  const banner = report.assets.images.find((i) => i.filename === 'banner.jpg');
  assert.ok(banner);
  assert.equal(banner.variants.length, 2);
  assert.equal(banner.label, 'Official Spacecraft Launch Banner');
});

test('extractPublicAssets captures <template> videos, video card links, icons, @font-face fonts, and rawHtml', () => {
  const html = `<!doctype html><html>
    <head>
      <link rel="icon" href="/favicon-32.png" sizes="32x32" />
      <link rel="mask-icon" href="/safari-pin.svg" />
      <link rel="preload" as="font" href="/fonts/aether-bold.woff2" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter" />
      <meta name="msapplication-TileImage" content="/tile-144.png" />
      <style>
        @font-face {
          font-family: 'Orbital Sans';
          font-weight: 700;
          src: url('/fonts/orbital.woff2') format('woff2');
        }
        .badge { background-image: url('/icons/verified-badge.svg'); }
      </style>
    </head>
    <body>
      <svg><use href="/icons/sprite.svg#play"></use></svg>
      <template id="lazy-card">
        <video poster="/tpl-poster.jpg"><source src="https://cdn.example.org/tpl-clip.mp4" type="video/mp4" /></video>
      </template>
      <article class="video-card">
        <a href="/watch?v=abc123" title="Deep Space Telemetry Tour">
          <img src="/thumb-1.jpg" alt="Deep Space Telemetry Tour" />
          <span class="duration">18:42</span>
        </a>
      </article>
    </body>
  </html>`;

  const report = extractPublicAssets(html, 'https://example.org/gallery');
  // Template video discovered
  assert.ok(report.assets.videos.some((v) => v.url === 'https://cdn.example.org/tpl-clip.mp4'));
  // Linked video card discovered with duration and poster
  assert.equal(report.assets.videoLinks.length, 1);
  assert.equal(report.assets.videoLinks[0].url, 'https://example.org/watch?v=abc123');
  assert.equal(report.assets.videoLinks[0].duration, '18:42');
  assert.equal(report.assets.videoLinks[0].poster, 'https://example.org/thumb-1.jpg');

  // Icons extracted
  const iconUrls = report.assets.icons.map((i) => i.url);
  assert.ok(iconUrls.includes('https://example.org/favicon-32.png'));
  assert.ok(iconUrls.includes('https://example.org/safari-pin.svg'));
  assert.ok(iconUrls.includes('https://example.org/tile-144.png'));
  assert.ok(iconUrls.includes('https://example.org/icons/sprite.svg'));
  assert.ok(iconUrls.includes('https://example.org/icons/verified-badge.svg'));

  // Fonts extracted with @font-face family label + preload + Google font stylesheet
  const fontUrls = report.assets.fonts.map((f) => f.url);
  assert.ok(fontUrls.includes('https://example.org/fonts/orbital.woff2'));
  assert.ok(fontUrls.includes('https://example.org/fonts/aether-bold.woff2'));
  assert.ok(fontUrls.includes('https://fonts.googleapis.com/css2?family=Inter'));
  const orbitalFont = report.assets.fonts.find((f) => f.url.endsWith('orbital.woff2'));
  assert.equal(orbitalFont.label, 'Orbital Sans');

  // Complete HTML preserved
  assert.equal(report.pageContent.rawHtml, html);
  assert.equal(report.pageContent.rawHtmlTruncated, false);

  // extractCssAssets resolves relative URLs against stylesheet base
  const imageMap = new Map();
  const fontMap = new Map();
  const iconMap = new Map();
  extractCssAssets(
    `@font-face { font-family: 'HUD'; src: url('../fonts/hud.woff2'); } .bg { background: url('bg-grid.png'); }`,
    'https://cdn.example.org/assets/css/main.css',
    { imageMap, fontMap, iconMap, sourceLabel: 'external-css' }
  );
  assert.ok(fontMap.has('https://cdn.example.org/assets/fonts/hud.woff2'));
  assert.ok(imageMap.has('https://cdn.example.org/assets/css/bg-grid.png'));
});

test('extractPublicAssets decodes hex-escaped script trailers with metadata and filters generic /watch links', () => {
  const html = `<!doctype html><html><body>
    <nav><a href="/watch">Ways to Watch</a></nav>
    <script>
      window.reactContext = {
        "trailers": [
          {
            "__typename": "Supplemental",
            "artwork": {"__typename": "Image", "url": "https:\\x2F\\x2Fcdn.example.org\\x2Fposter-s2.jpg"},
            "playableVideo": {"__typename": "PlayableVideo", "url": "https\\x3A\\x2F\\x2Fcdn.example.org\\x2Fs2-trailer.mp4\\x3Fv=1\\x26e=999"},
            "runtimeSec": 114,
            "title": "Season 2 Trailer",
            "type": "TRAILER"
          },
          {
            "__typename": "Supplemental",
            "artwork": {"__typename": "Image", "url": "https:\\u002F\\u002Fcdn.example.org\\u002Fposter-recap.jpg"},
            "playableVideo": {"__typename": "PlayableVideo", "url": "https\\u003A\\u002F\\u002Fcdn.example.org\\u002Fs1-recap.mp4\\u003Fv=1"},
            "runtimeSec": 119,
            "title": "Season 1 Recap",
            "type": "RECAP"
          }
        ]
      };
    </script>
  </body></html>`;

  const report = extractPublicAssets(html, 'https://stream.example.org/title/80237957');
  assert.equal(report.assets.videos.length, 2);
  const trailer = report.assets.videos.find((v) => v.filename === 's2-trailer.mp4');
  assert.ok(trailer);
  assert.equal(trailer.label, 'Season 2 Trailer');
  assert.equal(trailer.duration, '01:54');
  assert.equal(trailer.poster, 'https://cdn.example.org/poster-s2.jpg');

  const recap = report.assets.videos.find((v) => v.filename === 's1-recap.mp4');
  assert.ok(recap);
  assert.equal(recap.label, 'Season 1 Recap');
  assert.equal(recap.duration, '01:59');

  // Generic navigation "/watch" ("Ways to Watch") must not appear as a blank video card
  assert.equal(report.assets.videoLinks.length, 0);
});

test('extractPublicAssets parses JS hydration state for Seasons, Episodes, mediaTracks, cast, and merges dynamic text', () => {
  const stateObj = {
    webLoggedOutDetailPage_data: {
      videos: [
        {
          title: 'Sky Nations',
          seasons: {
            edges: [
              {
                node: {
                  __typename: 'Season',
                  title: 'Season 1',
                  episodes: {
                    edges: [
                      {
                        node: {
                          __typename: 'Episode',
                          videoId: 1001,
                          number: 1,
                          runtimeSec: 3600,
                          title: 'Pilot Rising',
                          shortSynopsis: 'Season one premiere.',
                          merchStill300: { url: 'https://cdn.example.org/s1e1.jpg', width: 300, height: 169 },
                        },
                      },
                    ],
                  },
                },
              },
              {
                node: {
                  __typename: 'Season',
                  title: 'Season 2',
                  episodes: {
                    edges: [
                      {
                        node: {
                          __typename: 'Episode',
                          videoId: 2001,
                          number: 1,
                          runtimeSec: 3120,
                          title: 'Earth Citadel',
                          shortSynopsis: 'Public episode preview stream included.',
                          merchStill300: { url: 'https://cdn.example.org/s2e1.jpg', width: 300, height: 169 },
                          playableVideo: { url: 'https://cdn.example.org/s2e1-public.mp4' },
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
          mediaTracks: {
            audioTracks: [{ language: 'English [Original]' }, { language: 'Tamil' }],
            subtitles: [{ language: 'English' }],
          },
          actors: [{ name: 'Gordon Cormier' }],
          genres: [{ name: 'Fantasy' }],
          similarVideos: [
            {
              __typename: 'Movie',
              videoId: 9001,
              title: 'Companion Film',
              boxshot300: { url: 'https://cdn.example.org/rel-9001.jpg', width: 300, height: 420 },
            },
          ],
        },
      ],
    },
  };

  const escapedJson = JSON.stringify(stateObj).replace(/\//g, '\\x2F');
  const html = `<!doctype html><html><body><p>Base intro text.</p><script>netflix.reactContext = ${escapedJson};</script></body></html>`;

  const report = extractPublicAssets(html, 'https://stream.example.org/in/title/8000');

  assert.equal(report.metadata.embeddedJson.length, 1);
  assert.equal(report.telemetry.counts.episodes, 2);
  assert.equal(report.assets.episodes.length, 2);

  const ep1 = report.assets.episodes.find((e) => e.title === 'Pilot Rising');
  assert.ok(ep1);
  assert.equal(ep1.seasonTitle, 'Season 1');
  assert.equal(ep1.duration, '01:00:00');
  assert.equal(ep1.isPublicStream, false);
  assert.equal(ep1.posterUrl, 'https://cdn.example.org/s1e1.jpg');

  const ep2 = report.assets.episodes.find((e) => e.title === 'Earth Citadel');
  assert.ok(ep2);
  assert.equal(ep2.seasonTitle, 'Season 2');
  assert.equal(ep2.isPublicStream, true);
  assert.equal(ep2.streamUrl, 'https://cdn.example.org/s2e1-public.mp4');
  // Public episode video stream is also added directly into playable videos
  assert.ok(report.assets.videos.some((v) => v.url === 'https://cdn.example.org/s2e1-public.mp4'));

  // Episode stills & related posters included in Images
  assert.ok(report.assets.images.some((img) => img.url === 'https://cdn.example.org/s1e1.jpg'));
  assert.ok(report.assets.images.some((img) => img.url === 'https://cdn.example.org/rel-9001.jpg'));

  // Catalog metadata & dynamic plainText capture
  assert.deepEqual(report.assets.catalogMeta.audioLanguages, ['English [Original]', 'Tamil']);
  assert.deepEqual(report.assets.catalogMeta.subtitles, ['English']);
  assert.deepEqual(report.assets.catalogMeta.cast, ['Gordon Cormier']);
  assert.equal(report.assets.catalogMeta.relatedItems.length, 1);
  assert.equal(report.assets.catalogMeta.relatedItems[0].url, 'https://stream.example.org/in/title/9001');

  assert.ok(report.pageContent.plainText.includes('Pilot Rising'));
  assert.ok(report.pageContent.plainText.includes('Audio Languages: English [Original], Tamil'));
});
