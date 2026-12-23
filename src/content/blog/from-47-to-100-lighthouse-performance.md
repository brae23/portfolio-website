---
title: "From 47 to 100: Debugging a 34-Second LCP Regression on an Astro Portfolio"
description: "How a single UI refresh tanked my static Astro site's Lighthouse Performance score to 47 with 34.5s LCP and 2.8s Total Blocking Time—and the exact fixes that brought it to 100/100 across global regions."
pubDate: 2026-12-23T21:40:00Z
tags:
  - Performance
  - Astro
  - Web Vitals
  - Lighthouse
  - Frontend
readTime: "6 min read"
repoUrl: "https://github.com/brae23/portfolio-website"
liveUrl: "https://brendanrae.net"
draft: false
---

<div class="tldr-box">
  <div class="tldr-label">Executive Summary</div>
  <p style="margin-bottom: 0.75rem;">
    After modernizing the UI of this portfolio, a multi-region mobile Lighthouse run came back with a brutal <strong>47 / 100 Performance score</strong>, a <strong>34.5-second Largest Contentful Paint (LCP)</strong>, and up to <strong>2.8 seconds of Total Blocking Time (TBT)</strong>—on a static Astro site shipping ~300 bytes of JavaScript.
  </p>
  <p style="margin-bottom: 0;">
    Moving raw DSLR portraits into Astro's build-time <code>&lt;Picture /&gt;</code> pipeline (AVIF + WebP), inlining our tiny CSS bundle, switching Google Fonts to non-render-blocking variable fonts, and removing an <code>opacity: 0</code> entrance animation dropped LCP by <strong>97%</strong> and pushed mobile Performance to <strong>100 / 100 across 5 of 6 global regions</strong> (and 96 in the 6th).
  </p>
</div>

<div class="stats-grid">
  <div class="stat-card">
    <span class="stat-value">47 → 100</span>
    <span class="stat-label">Mobile Lighthouse Performance (5 of 6 global regions)</span>
  </div>
  <div class="stat-card">
    <span class="stat-value">34.5s → 0.89s</span>
    <span class="stat-label">Largest Contentful Paint (97% faster)</span>
  </div>
  <div class="stat-card">
    <span class="stat-value">2.8s → 22ms</span>
    <span class="stat-label">Total Blocking Time on throttled mobile CPU</span>
  </div>
  <div class="stat-card">
    <span class="stat-value">6.2 MB → 12–37 KB</span>
    <span class="stat-label">Hero portrait payload via AVIF/WebP (99.5% smaller)</span>
  </div>
</div>

## The Mystery: How Does a Zero-JS Static Site Score 47?

One of the main reasons I built this portfolio with **Astro** is that it ships static HTML and zero client-side framework JavaScript by default. The only script on the entire homepage is a ~300-byte event listener for the mobile hamburger menu.

So when I ran `brendanrae.net` through a multi-region mobile Lighthouse audit after a UI refresh, the numbers were startling:

- **Performance Score:** `47 / 100`
- **Largest Contentful Paint (LCP):** `33.2s – 34.5s` in US West, Finland, and Australia
- **Total Blocking Time (TBT):** `1.1s – 2.8s` across every region
- **Flagged Audits:** *Largest Contentful Paint*, *Improve image delivery*, *Network dependency tree*, *Render-blocking requests*, *Time to Interactive*, *Max Potential First Input Delay*, and *Minimize main-thread work*.

The weirdest clue was **2.8 seconds of Total Blocking Time** and *Minimize main-thread work* on a page with practically no JavaScript.

---

## Forensic Breakdown: Four Hidden Culprits

Inspecting the git diff from the UI refresh commit (`7752d2c`) immediately exposed what happened.

### 1. 6.2 MB DSLR Portraits Sitting in `public/`

Files in Astro's `public/` directory are copied verbatim into `dist/` without resizing or recompression. Two new camera portraits—and an oversized navbar headshot—had been dropped straight into `public/`:

| Asset | Before (`public/`) | Resolution | Rendered Size | After (`dist/_astro/`) |
|---|---|---|---|---|
| Home hero (`_DSC2847`) | **6,240 KB** | 4032 × 6048 (24.4 MP) | ~320 × 480 px | **8.3–37.2 KB** WebP / **12.8–55.2 KB** AVIF |
| About hero (`_DSC2478`) | **6,142 KB** | 3748 × 5622 (21.1 MP) | ~320 × 480 px | **5.3–22.7 KB** WebP / **8.6–38.1 KB** AVIF |
| Navbar avatar (`headshot2_cropped_circle`) | **74.3 KB** | 931 × 931 | 44 × 44 px | **1.2–4.9 KB** WebP / **2.0–7.6 KB** AVIF |
| About landscape (`acadia_vista_1`) | **209.9 KB** | 2208 × 1472 | ~600 × 400 px | **12.5–71.1 KB** WebP (`loading="lazy"`) |
| Unused `profile_picture.webp` | **478.9 KB** | 1656 × 2208 | Unused | Deleted |

That single mistake explained **both** the 34-second LCP and the 2.8-second TBT:

1. **The 34-second download:** Lighthouse emulates Slow 4G (~1.6 Mbps). Downloading a 6.24 MB hero image at 1.6 Mbps takes ~31–34 seconds before the browser can even paint it.
2. **The 2.8-second CPU stall with zero JS:** A `4032 × 6048` image expands to **24.4 million pixels (~97 MB of uncompressed RGBA bitmap)** in memory. Decoding and downscaling that massive bitmap on Lighthouse's 4× throttled mobile CPU saturates the main thread and rasterizer, triggering long tasks that show up directly as Total Blocking Time.

### 2. Render-Blocking Fonts & CSS Chains

The UI refresh also added a standard Google Fonts `<link rel="stylesheet">` requesting **10 static weights across 2 families** (`Inter` 300–700 and `Outfit` 400–800). Combined with Astro's default external stylesheets (~13.3 KB total raw CSS across two files), the browser had to walk a chained dependency tree (`HTML → Google Fonts CSS → .woff2 files` plus two local CSS requests) before painting.

### 3. An `opacity: 0` Page Entrance Animation

Every page wrapped `<main>` in a `0.6s` `fadeInAnimation` starting at `opacity: 0`. Browsers intentionally do not count `opacity: 0` elements as painted for First Contentful Paint (FCP) or LCP—meaning the animation itself was artificially holding back initial paint metrics.

### 4. Structural HTML, Paint, and SEO Hygiene

A few smaller issues compounded the problem:
- `<header>` was placed between `</head>` and `<body>` in `MainLayout.astro`, forcing HTML parser error recovery.
- `background-attachment: fixed` on `html` with two large radial gradients triggered expensive scroll repainting on mobile.
- Missing `public/robots.txt` caused the host's fallback response to fail Lighthouse's `robots.txt is not valid` check, capping SEO at **92**.

---

## The Fixes

### 1. Build-Time Responsive Images with Astro `<Picture />`

I moved the raster images into `src/assets/` so Astro's built-in Sharp pipeline generates responsive AVIF and WebP variants sized to each container, with `fetchpriority="high"` on above-the-fold hero images and `loading="lazy"` below the fold:

```astro
<Picture
  src={heroProfileImg}
  formats={["avif"]}
  fallbackFormat="webp"
  widths={[240, 360, 480, 640]}
  sizes="(max-width: 800px) 40vw, 320px"
  width={320}
  height={480}
  quality={80}
  alt="Brendan Rae Profile"
  class="profile-img"
  loading="eager"
  decoding="async"
  fetchpriority="high"
  pictureAttributes={{ style: "display: contents;" }}
/>
```

Setting `fallbackFormat="webp"` instead of Astro's default PNG fallback also eliminated 200 KB+ fallback files and cut build times in half.

### 2. Inline Stylesheets & Non-Blocking Variable Fonts

Because the homepage CSS is tiny (~13 KB uncompressed, ~3 KB compressed), inlining it in `astro.config.mjs` removes external CSS round-trips completely:

```js
export default defineConfig({
  build: {
    inlineStylesheets: "always",
  },
});
```

For typography, I switched Google Fonts to **variable font ranges** (`Inter:wght@300..700` and `Outfit:wght@600..800`—two compact files instead of ten) and loaded the stylesheet asynchronously via `rel="preload"` + `media="print" onload="this.setAttribute('media','all')"` with a `<noscript>` fallback.

### 3. Frame-1 Paint, Valid HTML & `robots.txt`

- Removed the `opacity: 0` entrance animation on `<main>` across all pages so above-the-fold content paints on frame 1.
- Moved `<header>` inside `<body>` and replaced `background-attachment: fixed` with a GPU-composited `body::before` fixed gradient layer.
- Added a clean `public/robots.txt` (`User-agent: * / Allow: /`) to fix the malformed robots audit and unlock 100 SEO.

---

## Global Mobile Results: Before vs. After

Re-running the exact same 6-region mobile Lighthouse suite (Lighthouse `13.6.0`) immediately after deploying:

| Region | Before LCP | After LCP | Before TBT | After TBT | After Performance |
|---|---|---|---|---|---|
| **US West** (Oregon) | 34.1s | **892ms** | 1.9s | **22ms** | **100 / 100** |
| **US East** (Virginia) | 2.8s* | **856ms** | 1.6s | **219ms** | **96 / 100** |
| **Finland** (Hamina) | 33.2s | **879ms** | 2.8s | **72ms** | **100 / 100** |
| **Germany** (Frankfurt) | — | **850ms** | — | **0ms** | **100 / 100** |
| **Japan** (Tokyo) | 2.9s* | **943ms** | 1.1s | **22ms** | **100 / 100** |
| **Australia** (Sydney) | 34.5s | **877ms** | 1.9s | **53ms** | **100 / 100** |

*\*In the two pre-fix runs showing ~2.8s LCP, the hero text settled as the LCP candidate before the 6.2 MB portrait finished downloading.*

Cumulative Layout Shift stayed locked at **0** across every region, and the entire homepage HTML + CSS + inline mobile-nav script now ships in a single **20.8 KB** document (~5 KB compressed).

---

## Keeping It Honest: Automated Post-Deploy Audits

Performance regressions almost always sneak in quietly during routine content updates. To make sure this never happens silently again—and to let visitors inspect the live numbers without hurting performance—I added two pieces:

1. **A zero-JS expandable Lighthouse status pill** in the footer of every page, built with native HTML `<details>` / `<summary>` (0 bytes of JS, 0ms TBT, 0 CLS) plus a direct link to verify the live URL on PageSpeed Insights.
2. **A post-deploy GitHub Actions workflow** (`.github/workflows/lighthouse-audit.yml`) that runs after every push to `main` (and weekly on a schedule), queries the PageSpeed Insights mobile API for `/`, `/about`, `/resume`, and `/blog`, and writes the latest scores into `src/data/lighthouse.json`.

Click the **Lighthouse pill** in the footer below to inspect the latest mobile metrics for this page—or run a live verification yourself.
