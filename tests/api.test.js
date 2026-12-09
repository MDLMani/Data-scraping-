import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, sanitizeDownloadFilename } from '../server/app.js';

async function withTestServer(appOptions, fn) {
  const app = createApp(appOptions);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('sanitizeDownloadFilename prevents path traversal and header injection', () => {
  assert.equal(
    sanitizeDownloadFilename('../../etc/passwd\r\nX-Inject: 1', 'https://example.com/a.png'),
    'passwd__X-Inject_ 1'
  );
  assert.equal(
    sanitizeDownloadFilename('', 'https://example.com/media/clip.mp4'),
    'clip.mp4'
  );
});

test('API endpoints extract public HTML, enforce preview MIME safety, and stream downloads', async () => {
  const publicLookup = async () => [{ address: '93.184.216.34' }];

  const mockFetch = async (url) => {
    if (url === 'https://example.com/page') {
      return new Response(
        '<html><head><title>Test Page</title><link rel="stylesheet" href="/css/theme.css"/></head><body><img src="/pic.png" alt="Pic"/><audio src="/sound.mp3"></audio></body></html>',
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
      );
    }
    if (url === 'https://example.com/css/theme.css') {
      return new Response(
        `@font-face { font-family: 'ThemeFont'; src: url('../fonts/theme.woff2') format('woff2'); } .icon { background: url('../icons/star-icon.png'); }`,
        { status: 200, headers: { 'content-type': 'text/css; charset=utf-8' } }
      );
    }
    if (url === 'https://example.com/pic.png') {
      return new Response(Uint8Array.from([137, 80, 78, 71]), {
        status: 200,
        headers: { 'content-type': 'image/png', 'content-length': '4' },
      });
    }
    if (url === 'https://example.com/vector.svg') {
      return new Response('<svg></svg>', {
        status: 200,
        headers: { 'content-type': 'image/svg+xml' },
      });
    }
    if (url === 'https://example.com/paid') {
      return new Response('Subscription required', { status: 402 });
    }
    if (url === 'https://example.com/waf') {
      return new Response(
        '<html><script src="https://x.awswaf.com/challenge.js"></script></html>',
        {
          status: 202,
          headers: {
            'content-type': 'text/html',
            'x-amzn-waf-action': 'challenge',
          },
        }
      );
    }
    if (url === 'https://example.com/stream.m3u8') {
      return new Response(
        '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720\n720p.m3u8\n',
        { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } }
      );
    }
    if (url === 'https://example.com/drm.m3u8') {
      return new Response(
        '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key"\n#EXTINF:5.0,\nseg1.ts\n',
        { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } }
      );
    }
    if (url === 'https://example.com/redirect-video.mp4') {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://cdn.example.com/real-video.mp4' },
      });
    }
    if (url === 'https://cdn.example.com/real-video.mp4') {
      return new Response(Uint8Array.from([0, 0, 0, 24]), {
        status: 206,
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': '4',
          'content-range': 'bytes 0-3/100',
        },
      });
    }
    return new Response('Not Found', { status: 404 });
  };

  await withTestServer(
    { fetchImpl: mockFetch, lookupFn: publicLookup },
    async (baseUrl) => {
      // 1. Health check
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = await healthRes.json();
      assert.equal(health.ok, true);

      // 2. Extract public HTML
      const extractRes = await fetch(`${baseUrl}/api/extract`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/page' }),
      });
      assert.equal(extractRes.status, 200);
      const report = await extractRes.json();
      assert.equal(report.metadata.title, 'Test Page');
      assert.ok(
        report.assets.fonts.some((f) => f.url === 'https://example.com/fonts/theme.woff2'),
        'External linked CSS @font-face font extracted'
      );
      assert.ok(
        report.assets.icons.some((i) => i.url === 'https://example.com/icons/star-icon.png'),
        'External linked CSS icon extracted'
      );
      assert.ok(report.pageContent.rawHtml.includes('ThemeFont') === false);
      assert.ok(report.pageContent.rawHtml.includes('/css/theme.css'));
      assert.equal(report.assets.images.length, 1);
      assert.equal(report.assets.audio.length, 1);

      // 3. Block private IP
      const privateRes = await fetch(`${baseUrl}/api/extract`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'http://127.0.0.1:9000/' }),
      });
      assert.equal(privateRes.status, 403);
      const privateBody = await privateRes.json();
      assert.equal(privateBody.error.code, 'PRIVATE_IP_BLOCKED');

      // 4. Report restricted/paid response without bypass
      const paidRes = await fetch(`${baseUrl}/api/extract`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/paid' }),
      });
      assert.equal(paidRes.status, 402);
      const paidBody = await paidRes.json();
      assert.equal(paidBody.error.code, 'RESTRICTED_CONTENT');

      // 5. Inline preview allows PNG, rejects SVG inline preview
      const previewPng = await fetch(
        `${baseUrl}/api/preview?url=${encodeURIComponent('https://example.com/pic.png')}`
      );
      assert.equal(previewPng.status, 200);
      assert.equal(previewPng.headers.get('x-content-type-options'), 'nosniff');

      const previewSvg = await fetch(
        `${baseUrl}/api/preview?url=${encodeURIComponent('https://example.com/vector.svg')}`
      );
      assert.equal(previewSvg.status, 415);

      // 6. Challenge-gated response detected cleanly
      const wafRes = await fetch(`${baseUrl}/api/extract`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/waf' }),
      });
      assert.equal(wafRes.status, 403);
      const wafBody = await wafRes.json();
      assert.equal(wafBody.error.code, 'CHALLENGE_GATED');

      // 7. Probe asset metadata (file size + MIME)
      const probeRes = await fetch(`${baseUrl}/api/probe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ urls: ['https://example.com/pic.png'] }),
      });
      assert.equal(probeRes.status, 200);
      const probeBody = await probeRes.json();
      assert.equal(probeBody.results['https://example.com/pic.png'].byteSize, 4);
      assert.equal(
        probeBody.results['https://example.com/pic.png'].contentType,
        'image/png'
      );

      // 8. Local HTML extraction endpoint
      const localHtmlRes = await fetch(`${baseUrl}/api/extract-html`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          html: '<html><head><title>Saved</title></head><body><img src="/poster.jpg" alt="Poster"/></body></html>',
          baseUrl: 'https://movies.example.org/title/1',
        }),
      });
      assert.equal(localHtmlRes.status, 200);
      const localHtmlBody = await localHtmlRes.json();
      assert.equal(localHtmlBody.mode, 'imported-html');
      assert.equal(
        localHtmlBody.assets.images[0].url,
        'https://movies.example.org/poster.jpg'
      );

      // 9. Inspect stream manifest endpoint
      const manifestRes = await fetch(`${baseUrl}/api/inspect-manifest`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/stream.m3u8' }),
      });
      assert.equal(manifestRes.status, 200);
      const manifestBody = await manifestRes.json();
      assert.equal(manifestBody.encrypted, false);
      assert.equal(manifestBody.variants.length, 1);
      assert.equal(manifestBody.variants[0].quality, '720p HD');

      // 10. Preview preserves Range across 302 redirect and infers video/mp4 from octet-stream
      const rangeVid = await fetch(
        `${baseUrl}/api/preview?url=${encodeURIComponent('https://example.com/redirect-video.mp4')}`,
        { headers: { Range: 'bytes=0-3' } }
      );
      assert.equal(rangeVid.status, 206);
      assert.equal(rangeVid.headers.get('content-type'), 'video/mp4');
      assert.equal(rangeVid.headers.get('content-range'), 'bytes 0-3/100');

      // 11. Preview rewrites unencrypted HLS playlists and blocks encrypted DRM playlists
      const hlsOk = await fetch(
        `${baseUrl}/api/preview?url=${encodeURIComponent('https://example.com/stream.m3u8')}`
      );
      assert.equal(hlsOk.status, 200);
      const hlsBody = await hlsOk.text();
      assert.ok(hlsBody.includes('/api/preview?url=https%3A%2F%2Fexample.com%2F720p.m3u8'));

      const hlsDrm = await fetch(
        `${baseUrl}/api/preview?url=${encodeURIComponent('https://example.com/drm.m3u8')}`
      );
      assert.equal(hlsDrm.status, 403);

      // 12. Download proxy sets attachment + sandbox CSP
      const dlRes = await fetch(
        `${baseUrl}/api/download?url=${encodeURIComponent('https://example.com/pic.png')}&filename=custom.png`
      );
      assert.equal(dlRes.status, 200);
      assert.equal(
        dlRes.headers.get('content-disposition'),
        'attachment; filename="custom.png"'
      );
      assert.equal(
        dlRes.headers.get('content-security-policy'),
        "default-src 'none'; sandbox"
      );
      const dlBytes = new Uint8Array(await dlRes.arrayBuffer());
      assert.deepEqual(Array.from(dlBytes), [137, 80, 78, 71]);
    }
  );
});
