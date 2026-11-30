# Technical SEO check: http://127.0.0.1:8765/

*Generated 2026-01-15T10:00:00Z · open-seo v1.0.0*

## Score: 75/100 (grade C)

`███████████████░░░░░` Fair — some issues are holding this back.

| Area | Score | Grade | Issues |
|---|---:|:---:|---:|
| Technical SEO | 73 | C | 5 |
| Crawlability (robots & sitemaps) | 90 | A | 2 |
| International | 52 | F | 4 |

Issues: 0 critical · 4 high · 1 medium · 6 low · 0 informational

## Fix these first (5 of 11)

Ordered by impact ÷ effort: the biggest wins for the least work come first.

### 1. hreflang points to a broken, redirected or non-canonical URL

🟠 High · **Fix now** · effort: quick · `INTL-HREFLANG-BROKEN`

**What we found:** 1 alternate URL(s) are broken or redirect.

**Evidence:**
- `en-UK → http://127.0.0.1:8765/uk/ → HTTP 404`

**Why it matters:** Alternates must be the canonical, indexable 200 URL of each version, otherwise Google may ignore the set.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/specialty/international/localized-versions)*

**How to fix:** Update hreflang URLs to the final canonical URLs.

**How to check it worked:** Re-run `/seo international http://127.0.0.1:8765/`.

### 2. Invalid hreflang language/region code

🟠 High · **Fix now** · effort: quick · `INTL-HREFLANG-INVALID`

**What we found:** 1 invalid hreflang code(s).

**Evidence:**
- `“en-UK”: the region code for the United Kingdom is GB, not UK`

**Why it matters:** Google ignores hreflang annotations with invalid codes (e.g. 'en-UK' instead of 'en-GB', or a region without a language).
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/specialty/international/localized-versions#language-codes)*

**How to fix:** Use ISO 639-1 language codes, optionally with an ISO 3166-1 Alpha-2 region: en, en-GB, pt-BR, x-default.

**How to check it worked:** Re-run `/seo international http://127.0.0.1:8765/`.

### 3. hreflang links are not reciprocal

🟠 High · **Fix next** · effort: moderate · `INTL-HREFLANG-RETURN`

**What we found:** 1 alternate(s) don't link back.

**Evidence:**
- `it → http://127.0.0.1:8765/it/ does not link back to http://127.0.0.1:8765/`

**Why it matters:** If page A says B is its French version, B must link back to A. Google ignores annotations without return links.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/specialty/international/localized-versions#html)*

**How to fix:** Make every page in the set list every other page (and itself) with identical hreflang blocks.

**How to check it worked:** Re-run `/seo international http://127.0.0.1:8765/`.

### 4. Page is not served over HTTPS

🟠 High · **Fix next** · effort: moderate · `TECH-HTTPS`

**What we found:** The final URL uses http://.

**Evidence:**
- `Final URL: http://127.0.0.1:8765/`

**Why it matters:** HTTPS is a (light) Google ranking signal and Chrome marks HTTP pages 'Not secure', which hurts trust and conversions.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/page-experience)*

**How to fix:** Install a TLS certificate (free via Let's Encrypt or your host/CDN) and 301-redirect every http:// URL to https://.

**How to check it worked:** Open `http://` version of the URL: it should redirect to `https://`. Re-run `/seo page http://127.0.0.1:8765/`.

### 5. robots.txt blocks CSS or JavaScript

🟡 Medium · **Fix next** · effort: quick · `ROBOTS-BLOCKS-ASSETS`

**What we found:** Rendering resources are blocked for Googlebot.

**Evidence:**
- `Disallow: /*.js$`

**Why it matters:** Google renders pages like a browser. If CSS/JS is blocked it may see a broken page and misjudge mobile-friendliness and content.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)*

**How to fix:** Remove Disallow rules matching .css/.js files or asset folders.

**How to check it worked:** Re-run `/seo page http://127.0.0.1:8765/`; no blocked assets should be listed.

## Everything else

| # | Priority | Severity | Issue | Pages | Effort | ID |
|---:|---|---|---|---:|---|---|
| 6 | Nice to have | 🔵 Low | No x-default hreflang — No x-default alternate. | 1 | quick | `INTL-HREFLANG-XDEFAULT` |
| 7 | Nice to have | 🔵 Low | robots.txt contains lines crawlers ignore — 1 unsupported/invalid line(s). | 1 | quick | `ROBOTS-INVALID` |
| 8 | Nice to have | 🔵 Low | HTML is not compressed — The HTML response was not compressed. | 1 | quick | `TECH-COMPRESSION` |
| 9 | Nice to have | 🔵 Low | No favicon declared — No <link rel="icon"> on the home page. | 1 | quick | `TECH-FAVICON` |
| 10 | Nice to have | 🔵 Low | Missing social sharing tags (Open Graph) — Missing: og:image. | 1 | quick | `TECH-OG` |
| 11 | Nice to have | 🔵 Low | Render-blocking scripts in <head> — 1 synchronous script(s) in <head>. | 1 | moderate | `TECH-RENDER-BLOCKING` |

Ask for details on any of these, e.g. *"explain INTL-HREFLANG-XDEFAULT"*. Full evidence, fixes and re-tests are in the JSON report.

## What's already working

- ✅ Technical SEO: HTTP 200
- ✅ Technical SEO: No redirects
- ✅ Technical SEO: No noindex directive
- ✅ Technical SEO: Allowed by robots.txt
- ✅ Technical SEO: Self-referencing canonical
- ✅ Technical SEO: "Acme Bakery – Fresh Sourdough Bread in Springfield" (50 chars)
- ✅ Technical SEO: 140 chars
- ✅ Technical SEO: width=device-width, initial-scale=1
- ✅ Technical SEO: TTFB 42 ms
- ✅ Crawlability (robots & sitemaps): robots.txt found
- ✅ Crawlability (robots & sitemaps): Site is crawlable

## hreflang set

- `en` → http://127.0.0.1:8765/
- `it` → http://127.0.0.1:8765/it/
- `en-UK` → http://127.0.0.1:8765/uk/

## Page facts

| | |
|---|---|
| URL | http://127.0.0.1:8765/ |
| HTTP status | 200 |
| Response time | 42 ms to first byte, 58 ms total |
| Title | Acme Bakery – Fresh Sourdough Bread in Springfield |
| Meta description | Family-run bakery in Springfield baking naturally leavened sourdough, pastries and cakes every morning since 1998. Order online or visit us. |
| H1 | Fresh sourdough bread, baked in Springfield every morning |
| Canonical | http://127.0.0.1:8765/ |
| Language | en |
| Indexable | yes |
| Words | 131 |
| Links | 7 internal, 0 external |
| Images | 7 |
| HTML size | 2.7 KB |

---
*Automated checks are a starting point. Scores are a heuristic summary, not a Google metric. Confirm structured data with Google's Rich Results Test and real-world speed with PageSpeed Insights / Search Console.*
