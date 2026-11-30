# Page audit: http://127.0.0.1:8765/

*Generated 2026-01-15T10:00:00Z · open-seo v1.0.0*

## Score: 81/100 (grade B)

`████████████████░░░░` Good — a few improvements will make a real difference.

| Area | Score | Grade | Issues |
|---|---:|:---:|---:|
| Technical SEO | 73 | C | 5 |
| Content quality | 94 | A | 2 |
| Structured data | 94 | A | 2 |
| AI search readiness | 78 | C | 2 |
| Images | 72 | C | 8 |
| Local SEO | 93 | A | 1 |
| International | 52 | F | 4 |

Issues: 0 critical · 5 high · 3 medium · 16 low · 3 informational

## Fix these first (5 of 24)

Ordered by impact ÷ effort: the biggest wins for the least work come first.

### 1. An AI search crawler is blocked

🟠 High · **Fix now** · effort: quick · `GEO-SEARCH-BOT-BLOCKED`

**What we found:** 1 AI search/assistant crawler(s) can't fetch this page.

**Evidence:**
- `PerplexityBot (Perplexity, search) — Disallow: /`

**Why it matters:** Search/retrieval bots (e.g. OAI-SearchBot for ChatGPT search, PerplexityBot, Claude-SearchBot, Bingbot for Copilot) need access to show and cite your pages in AI answers. Blocking them removes you from those results.
*Evidence strength: Official crawler documentation — [source](https://docs.perplexity.ai/guides/bots)*

**How to fix:** If you want to appear in AI answers, remove the Disallow rules for the listed search bots in robots.txt (also check CDN/WAF bot blocking). Training bots can stay blocked.

**How to check it worked:** Re-run `/seo geo http://127.0.0.1:8765/`; the listed agents should show 'allowed'.

### 2. hreflang points to a broken, redirected or non-canonical URL

🟠 High · **Fix now** · effort: quick · `INTL-HREFLANG-BROKEN`

**What we found:** 1 alternate URL(s) are broken or redirect.

**Evidence:**
- `en-UK → http://127.0.0.1:8765/uk/ → HTTP 404`

**Why it matters:** Alternates must be the canonical, indexable 200 URL of each version, otherwise Google may ignore the set.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/specialty/international/localized-versions)*

**How to fix:** Update hreflang URLs to the final canonical URLs.

**How to check it worked:** Re-run `/seo international http://127.0.0.1:8765/`.

### 3. Invalid hreflang language/region code

🟠 High · **Fix now** · effort: quick · `INTL-HREFLANG-INVALID`

**What we found:** 1 invalid hreflang code(s).

**Evidence:**
- `“en-UK”: the region code for the United Kingdom is GB, not UK`

**Why it matters:** Google ignores hreflang annotations with invalid codes (e.g. 'en-UK' instead of 'en-GB', or a region without a language).
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/specialty/international/localized-versions#language-codes)*

**How to fix:** Use ISO 639-1 language codes, optionally with an ISO 3166-1 Alpha-2 region: en, en-GB, pt-BR, x-default.

**How to check it worked:** Re-run `/seo international http://127.0.0.1:8765/`.

### 4. hreflang links are not reciprocal

🟠 High · **Fix next** · effort: moderate · `INTL-HREFLANG-RETURN`

**What we found:** 1 alternate(s) don't link back.

**Evidence:**
- `it → http://127.0.0.1:8765/it/ does not link back to http://127.0.0.1:8765/`

**Why it matters:** If page A says B is its French version, B must link back to A. Google ignores annotations without return links.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/specialty/international/localized-versions#html)*

**How to fix:** Make every page in the set list every other page (and itself) with identical hreflang blocks.

**How to check it worked:** Re-run `/seo international http://127.0.0.1:8765/`.

### 5. Page is not served over HTTPS

🟠 High · **Fix next** · effort: moderate · `TECH-HTTPS`

**What we found:** The final URL uses http://.

**Evidence:**
- `Final URL: http://127.0.0.1:8765/`

**Why it matters:** HTTPS is a (light) Google ranking signal and Chrome marks HTTP pages 'Not secure', which hurts trust and conversions.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/page-experience)*

**How to fix:** Install a TLS certificate (free via Let's Encrypt or your host/CDN) and 301-redirect every http:// URL to https://.

**How to check it worked:** Open `http://` version of the URL: it should redirect to `https://`. Re-run `/seo page http://127.0.0.1:8765/`.

## Everything else

| # | Priority | Severity | Issue | Pages | Effort | ID |
|---:|---|---|---|---:|---|---|
| 6 | Fix next | 🟡 Medium | Organization identity isn't machine-readable — The home page doesn't describe the organisation in structured data with sameAs profile links. | 1 | quick | `GEO-ENTITY` |
| 7 | Fix next | 🟡 Medium | Likely hero image is lazy-loaded — The first image on the page is lazy-loaded. | 1 | quick | `IMG-LAZY-LCP` |
| 8 | Fix next | 🟡 Medium | LocalBusiness markup is incomplete — Bakery markup is missing: telephone, openingHoursSpecification, geo, address.addressCountry. | 1 | quick | `LOCAL-SCHEMA-FIELDS` |
| 9 | Nice to have | 🔵 Low | Vague link text — 1 vague and 0 empty link label(s). | 1 | quick | `CONT-ANCHOR-TEXT` |
| 10 | Nice to have | 🔵 Low | Images without alt text — 1 of 7 images have no alt attribute. | 1 | quick | `IMG-ALT-MISSING` |
| 11 | Nice to have | 🔵 Low | Alt text is a filename or generic word — 1 image(s) have meaningless alt text. | 1 | quick | `IMG-ALT-POOR` |
| 12 | Nice to have | 🔵 Low | Images without width and height — 1 of 7 images lack width/height attributes. | 1 | quick | `IMG-DIMENSIONS` |
| 13 | Nice to have | 🔵 Low | Below-the-fold images are not lazy-loaded — None of the 4 images after the first three are lazy-loaded. | 1 | quick | `IMG-NO-LAZY` |
| 14 | Nice to have | 🔵 Low | No x-default hreflang — No x-default alternate. | 1 | quick | `INTL-HREFLANG-XDEFAULT` |
| 15 | Nice to have | 🔵 Low | Structured data could include recommended properties — 2 recommended propert(y/ies) could be added. | 1 | quick | `SCHEMA-RECOMMENDED` |
| 16 | Nice to have | 🔵 Low | HTML is not compressed — The HTML response was not compressed. | 1 | quick | `TECH-COMPRESSION` |
| 17 | Nice to have | 🔵 Low | No favicon declared — No <link rel="icon"> on the home page. | 1 | quick | `TECH-FAVICON` |
| 18 | Nice to have | 🔵 Low | Missing social sharing tags (Open Graph) — Missing: og:image. | 1 | quick | `TECH-OG` |
| 19 | Nice to have | 🔵 Low | Images use older formats — 7 images are JPEG/PNG/GIF without a WebP/AVIF alternative. | 1 | moderate | `IMG-FORMAT` |
| 20 | Nice to have | 🔵 Low | Large image files — 1 image(s) are over 300 KB. | 1 | moderate | `IMG-HEAVY` |
| 21 | Nice to have | 🔵 Low | Large images have no srcset — 1 large image(s) have no srcset. | 1 | moderate | `IMG-RESPONSIVE` |
| 22 | Nice to have | 🔵 Low | This page type could use more specific structured data — Looks like a home page; consider adding: WebSite. | 1 | moderate | `SCHEMA-SUGGEST` |
| 23 | Nice to have | 🔵 Low | Render-blocking scripts in <head> — 1 synchronous script(s) in <head>. | 1 | moderate | `TECH-RENDER-BLOCKING` |
| 24 | Nice to have | 🔵 Low | Very little text on the page — About 131 words of visible text — light for a home page. | 1 | significant | `CONT-THIN` |

Ask for details on any of these, e.g. *"explain GEO-ENTITY"*. Full evidence, fixes and re-tests are in the JSON report.

## For your information

- **No llms.txt file (optional)** — No /llms.txt file (optional). llms.txt is a proposed convention for giving AI tools a curated map of your site. It's cheap to add, but no major search engine has said it uses it — Google does not — so treat it as optional. ([source](https://llmstxt.org/))
- **AI training crawlers are blocked (policy choice)** — 1 AI training crawler(s) are blocked. Blocking training crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot…) stops your content being used to train models. It does not affect Google Search rankings and is a legitimate choice. ([source](https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers))
- **No map or directions link** — No map embed or directions link found. A map or directions link helps visitors find you. It's a convenience, not a ranking factor. ([source](https://support.google.com/business/answer/7091))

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
- ✅ Content quality: H1: Fresh sourdough bread, baked in Springfield every morning
- ✅ Content quality: 7 unique internal links
- ✅ Structured data: Found: Bakery, PostalAddress
- ✅ Structured data: No required properties missing
- ✅ AI search readiness: 131 words available without JavaScript
- ✅ AI search readiness: 1 H2/H3, 1 lists, 0 tables
- ✅ Local SEO: Phone and address visible

## AI crawler access

| Crawler | Owner | Purpose | Access | Rule |
|---|---|---|---|---|
| OAI-SearchBot | OpenAI | search | ✅ allowed | no matching rule |
| ChatGPT-User | OpenAI | user-fetch | ✅ allowed | no matching rule |
| GPTBot | OpenAI | training | ⛔ blocked | Disallow: / |
| Claude-SearchBot | Anthropic | search | ✅ allowed | no matching rule |
| Claude-User | Anthropic | user-fetch | ✅ allowed | no matching rule |
| ClaudeBot | Anthropic | training | ✅ allowed | no matching rule |
| PerplexityBot | Perplexity | search | ⛔ blocked | Disallow: / |
| Perplexity-User | Perplexity | user-fetch | ✅ allowed | no matching rule |
| Google-Extended | Google | training | ✅ allowed | no matching rule |
| Applebot-Extended | Apple | training | ✅ allowed | no matching rule |
| Bingbot | Microsoft (Bing, Copilot) | search | ✅ allowed | no matching rule |
| CCBot | Common Crawl | training | ✅ allowed | no matching rule |

*search* = shows/cites pages in AI answers · *user-fetch* = fetches a page when a user asks · *training* = collects data for model training (blocking is a policy choice).

## hreflang set

- `en` → http://127.0.0.1:8765/
- `it` → http://127.0.0.1:8765/it/
- `en-UK` → http://127.0.0.1:8765/uk/

## Suggested structured data (draft)

Starting points generated from what's on the page. Replace every `<…>` placeholder with real, visible information before publishing, then test it.

**WebSite**

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "WebSite",
  "name": "Acme Bakery – Fresh Sourdough Bread in Springfield",
  "url": "http://127.0.0.1:8765/"
}
</script>
```

Structured data types found: Bakery, PostalAddress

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
