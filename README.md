# AETHER // Public Web Asset Inspector

An open-source (MIT) web inspection tool that fetches **publicly accessible** web pages, parses their HTML/DOM media and structured data, displays previews in a spatial-glass HUD, and lets users selectively download individual assets or export metadata manifests.

## Scope & Safeguards

- **Publicly Accessible Resources Only:** Fetches standard public HTTP/HTTPS pages with a transparent `User-Agent` and never forwards credentials, spoofs search-bot headers, or bypasses authentication, paywalls, subscriptions, or DRM.
- **SSRF Protection:** Blocks loopback, private RFC 1918, CGNAT, link-local (`169.254.0.0/16`), and private IPv6 destinations at both URL validation and DNS resolution (including across redirects).
- **Safe Previews & Downloads:** `/api/preview` restricts inline rendering to safe raster image, audio, and video MIME types with `X-Content-Type-Options: nosniff`; `/api/download` forces `Content-Disposition: attachment` and sandboxed CSP headers.

## Features

- **Images:** Extracts `<img>` (`src` & `srcset`), `<picture><source>`, icons, CSS `url(...)`, `og:image`, and `twitter:image`.
- **Videos & Audio:** Extracts `<video>`, `<audio>`, `<source>`, `og:video`, `og:audio`, and direct media links with built-in HTML5 players. Adaptive `.m3u8`/`.mpd` manifests are labeled clearly without DRM circumvention.
- **Structured Data & Documents:** Extracts HTML `<table>` datasets (exportable to CSV/JSON), JSON-LD blocks, OpenGraph/Twitter metadata, RSS/Atom feeds, documents (`.pdf`, `.json`, `.csv`, `.xml`, etc.), and public stylesheets/scripts.

## Quick Start

```bash
npm install
npm run dev
```

- Frontend Dev UI: `http://127.0.0.1:5173`
- Backend API Server: `http://127.0.0.1:3001`

### Production Build

```bash
npm run build
npm start
```

### Tests

```bash
npm test
```
