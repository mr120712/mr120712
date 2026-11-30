# Site audit: http://127.0.0.1:8765/

*Generated 2026-01-15T10:00:00Z · open-seo v1.0.0 · 8 pages crawled*

## Score: 69/100 (grade D)

`██████████████░░░░░░` Needs work — important problems found.

| Area | Score | Grade | Issues |
|---|---:|:---:|---:|
| Technical SEO | 49 | F | 13 |
| Content quality | 58 | F | 13 |
| Structured data | 71 | C | 7 |
| Crawlability (robots & sitemaps) | 83 | B | 5 |
| AI search readiness | 86 | B | 3 |
| Images | 84 | B | 8 |
| Local SEO | 96 | A | 1 |
| E-commerce | 88 | B | 3 |
| International | 73 | C | 4 |

Issues: 0 critical · 11 high · 13 medium · 33 low · 3 informational

## Fix these first (5 of 57)

Ordered by impact ÷ effort: the biggest wins for the least work come first.

### 1. Placeholder text left on the page

🟠 High · **Fix now** · effort: quick · `CONT-PLACEHOLDER`

**What we found:** Placeholder or template text found.

**Evidence:**
- `http://127.0.0.1:8765/about: Found: “Lorem ipsum”`

**Why it matters:** 'Lorem ipsum', 'Coming soon' or template text signals an unfinished page to users and search engines.
*Evidence strength: Heuristic — [source](https://developers.google.com/search/docs/fundamentals/creating-helpful-content)*

**How to fix:** Replace placeholder copy with real content, or noindex the page until it is ready.

**How to check it worked:** Re-run `/seo page http://127.0.0.1:8765/about`; this item should be gone.

### 2. Product offer data is incomplete

🟠 High · **Fix now** · effort: quick · `ECOM-OFFER`

**What we found:** Offer is missing: priceCurrency, availability.

**Evidence:**
- `http://127.0.0.1:8765/products/sourdough-loaf: Missing offers.priceCurrency`
- `http://127.0.0.1:8765/products/sourdough-loaf: Missing offers.availability`

**Why it matters:** Merchant listings need price, currency and availability to show; missing values make the item ineligible.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing)*

**How to fix:** Add offers.price, offers.priceCurrency and offers.availability (e.g. https://schema.org/InStock), matching the visible price.

**How to check it worked:** Rich Results Test shows a valid 'Merchant listing'.

### 3. An AI search crawler is blocked

🟠 High · **Fix now** · effort: quick · `GEO-SEARCH-BOT-BLOCKED`

**What we found:** 1 AI search/assistant crawler(s) can't fetch this page.

**Evidence:**
- `http://127.0.0.1:8765/: PerplexityBot (Perplexity, search) — Disallow: /`

**Why it matters:** Search/retrieval bots (e.g. OAI-SearchBot for ChatGPT search, PerplexityBot, Claude-SearchBot, Bingbot for Copilot) need access to show and cite your pages in AI answers. Blocking them removes you from those results.
*Evidence strength: Official crawler documentation — [source](https://docs.perplexity.ai/guides/bots)*

**How to fix:** If you want to appear in AI answers, remove the Disallow rules for the listed search bots in robots.txt (also check CDN/WAF bot blocking). Training bots can stay blocked.

**How to check it worked:** Re-run `/seo geo http://127.0.0.1:8765/`; the listed agents should show 'allowed'.

### 4. hreflang points to a broken, redirected or non-canonical URL

🟠 High · **Fix now** · effort: quick · `INTL-HREFLANG-BROKEN`

**What we found:** 1 alternate URL(s) are broken or redirect.

**Evidence:**
- `http://127.0.0.1:8765/: en-UK → http://127.0.0.1:8765/uk/ → HTTP 404`

**Why it matters:** Alternates must be the canonical, indexable 200 URL of each version, otherwise Google may ignore the set.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/specialty/international/localized-versions)*

**How to fix:** Update hreflang URLs to the final canonical URLs.

**How to check it worked:** Re-run `/seo international http://127.0.0.1:8765/`.

### 5. Invalid hreflang language/region code

🟠 High · **Fix now** · effort: quick · `INTL-HREFLANG-INVALID`

**What we found:** 1 invalid hreflang code(s).

**Evidence:**
- `http://127.0.0.1:8765/: “en-UK”: the region code for the United Kingdom is GB, not UK`

**Why it matters:** Google ignores hreflang annotations with invalid codes (e.g. 'en-UK' instead of 'en-GB', or a region without a language).
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/specialty/international/localized-versions#language-codes)*

**How to fix:** Use ISO 639-1 language codes, optionally with an ISO 3166-1 Alpha-2 region: en, en-GB, pt-BR, x-default.

**How to check it worked:** Re-run `/seo international http://127.0.0.1:8765/`.

## Everything else

| # | Priority | Severity | Issue | Pages | Effort | ID |
|---:|---|---|---|---:|---|---|
| 6 | Fix now | 🟠 High | Structured data contains a JSON syntax error — A JSON-LD block could not be parsed, so search engines ignore it. | 1 | quick | `SCHEMA-INVALID-JSON` |
| 7 | Fix now | 🟠 High | Structured data is missing required properties — 1 item(s) are missing properties Google requires for rich results. | 1 | quick | `SCHEMA-REQUIRED` |
| 8 | Fix now | 🟠 High | Internal links to broken pages — 1 broken internal URL(s) are linked. | 1 | quick | `SITE-BROKEN-LINKS` |
| 9 | Fix next | 🟠 High | Page is not served over HTTPS — Affects 7 of 8 crawled pages. Example: The final URL uses http://. | 7 | moderate | `TECH-HTTPS` |
| 10 | Fix next | 🟡 Medium | Missing meta description — Affects 2 of 8 crawled pages. Example: No meta description was found. | 2 | quick | `TECH-META-DESC-MISSING` |
| 11 | Fix next | 🟠 High | hreflang links are not reciprocal — 1 alternate(s) don't link back. | 1 | moderate | `INTL-HREFLANG-RETURN` |
| 12 | Fix next | 🟠 High | Sitemap lists URLs that shouldn't be indexed — 3 of 7 sampled sitemap URLs aren't clean, indexable 200 pages. | 1 | moderate | `SITEMAP-BAD-URLS` |
| 13 | Fix next | 🟡 Medium | Organization identity isn't machine-readable — The home page doesn't describe the organisation in structured data with sameAs profile links. | 1 | quick | `GEO-ENTITY` |
| 14 | Fix next | 🟡 Medium | Likely hero image is lazy-loaded — The first image on the page is lazy-loaded. | 1 | quick | `IMG-LAZY-LCP` |
| 15 | Fix next | 🟡 Medium | LocalBusiness markup is incomplete — Bakery markup is missing: telephone, openingHoursSpecification, geo, address.addressCountry. | 1 | quick | `LOCAL-SCHEMA-FIELDS` |
| 16 | Fix next | 🟡 Medium | robots.txt blocks CSS or JavaScript — Rendering resources are blocked for Googlebot. | 1 | quick | `ROBOTS-BLOCKS-ASSETS` |
| 17 | Fix next | 🟡 Medium | No canonical URL declared — No rel=canonical was found in the HTML or Link header. | 1 | quick | `TECH-CANONICAL-MISSING` |
| 18 | Fix next | 🟡 Medium | Canonical points to a different URL — The canonical points somewhere else, so this URL is unlikely to rank itself. | 1 | quick | `TECH-CANONICAL-OTHER` |
| 19 | Fix next | 🟡 Medium | Page tells search engines not to index it (noindex) — This page is excluded from search results by a noindex directive. Make sure that's intentional — if it is, this can be ignored. | 1 | quick | `TECH-NOINDEX` |
| 20 | Nice to have | 🔵 Low | Missing social sharing tags (Open Graph) — Affects 5 of 8 crawled pages. Example: Missing: og:image. | 5 | quick | `TECH-OG` |
| 21 | Fix next | 🟡 Medium | Few internal links — Affects 2 of 8 crawled pages. Example: Only 2 unique internal link(s). | 2 | moderate | `CONT-INTERNAL-LINKS` |
| 22 | Fix next | 🟡 Medium | No structured data (Schema.org) — Affects 2 of 8 crawled pages. Example: No JSON-LD, microdata or RDFa was found. | 2 | moderate | `SCHEMA-NONE` |
| 23 | Fix next | 🟡 Medium | Several pages share the same title — 1 title(s) are shared by multiple pages. | 2 | moderate | `SITE-DUP-TITLE` |
| 24 | Nice to have | 🔵 Low | No x-default hreflang — Affects 2 of 8 crawled pages. Example: No x-default alternate. | 2 | quick | `INTL-HREFLANG-XDEFAULT` |
| 25 | Nice to have | 🔵 Low | No BreadcrumbList markup on an inner page — Affects 2 of 8 crawled pages. Example: Inner page without BreadcrumbList markup. | 2 | quick | `SCHEMA-BREADCRUMB` |
| 26 | Nice to have | 🔵 Low | Structured data could include recommended properties — Affects 2 of 8 crawled pages. Example: 2 recommended propert(y/ies) could be added. | 2 | quick | `SCHEMA-RECOMMENDED` |
| 27 | Nice to have | 🔵 Low | HTML is not compressed — Affects 2 of 8 crawled pages. Example: The HTML response was not compressed. | 2 | quick | `TECH-COMPRESSION` |
| 28 | Fix next | 🟡 Medium | Many pages with very little content — 5 of 6 indexable pages have under 150 words. | 5 | significant | `SITE-THIN-PAGES` |
| 29 | Nice to have | 🔵 Low | Vague link text — 1 vague and 0 empty link label(s). | 1 | quick | `CONT-ANCHOR-TEXT` |
| 30 | Nice to have | 🔵 Low | Several H1 headings — 2 H1 headings found. | 1 | quick | `CONT-H1-MULTIPLE` |
| 31 | Nice to have | 🔵 Low | Heading levels are skipped — 1 jump(s) in heading levels. | 1 | quick | `CONT-HEADING-SKIP` |
| 32 | Nice to have | 🔵 Low | Walls of text — 1 paragraph(s) over 150 words. | 1 | quick | `CONT-LONG-PARAGRAPHS` |
| 33 | Nice to have | 🔵 Low | No visible author or publisher information — No author byline was detected on this article. | 1 | quick | `CONT-NO-AUTHOR` |
| 34 | Nice to have | 🔵 Low | No publish or update date on an article — No publish/updated date was detected. | 1 | quick | `CONT-NO-DATE` |
| 35 | Nice to have | 🔵 Low | Product page has no breadcrumb — No BreadcrumbList on this product page. | 1 | quick | `ECOM-BREADCRUMB` |
| 36 | Nice to have | 🔵 Low | Images without alt text — 1 of 7 images have no alt attribute. | 1 | quick | `IMG-ALT-MISSING` |
| 37 | Nice to have | 🔵 Low | Alt text is a filename or generic word — 1 image(s) have meaningless alt text. | 1 | quick | `IMG-ALT-POOR` |
| 38 | Nice to have | 🔵 Low | Images without width and height — 1 of 7 images lack width/height attributes. | 1 | quick | `IMG-DIMENSIONS` |
| 39 | Nice to have | 🔵 Low | Below-the-fold images are not lazy-loaded — None of the 4 images after the first three are lazy-loaded. | 1 | quick | `IMG-NO-LAZY` |
| 40 | Nice to have | 🔵 Low | robots.txt contains lines crawlers ignore — 1 unsupported/invalid line(s). | 1 | quick | `ROBOTS-INVALID` |
| 41 | Nice to have | 🔵 Low | Structured data type no longer gets rich results — Some markup no longer produces rich results. | 1 | quick | `SCHEMA-DEPRECATED` |
| 42 | Nice to have | 🔵 Low | Indexable pages missing from the sitemap — 1 crawled indexable page(s) aren't in the sitemap. | 1 | quick | `SITE-NOT-IN-SITEMAP` |
| 43 | Nice to have | 🔵 Low | Internal links that go through redirects — 1 internal link target(s) redirect. | 1 | quick | `SITE-REDIRECT-LINKS` |
| 44 | Nice to have | 🔵 Low | lastmod dates are missing, invalid or unreliable — lastmod values look unreliable. | 1 | quick | `SITEMAP-LASTMOD` |
| 45 | Nice to have | 🔵 Low | No favicon declared — No <link rel="icon"> on the home page. | 1 | quick | `TECH-FAVICON` |
| 46 | Nice to have | 🔵 Low | Meta description is very short or very long — The meta description is 11 characters long. | 1 | quick | `TECH-META-DESC-LENGTH` |
| 47 | Nice to have | 🔵 Low | Title is very short or likely to be truncated — The title is 5 characters long. | 1 | quick | `TECH-TITLE-LENGTH` |
| 48 | Fix next | 🟡 Medium | Very little text on the page — Affects 4 of 8 crawled pages. Example: About 131 words of visible text — light for a home page. | 4 | significant | `CONT-THIN` |
| 49 | Nice to have | 🔵 Low | This page type could use more specific structured data — Affects 3 of 8 crawled pages. Example: Looks like a home page; consider adding: WebSite. | 3 | moderate | `SCHEMA-SUGGEST` |
| 50 | Nice to have | 🔵 Low | Several pages share the same meta description — 1 meta description(s) are shared by multiple pages. | 2 | moderate | `SITE-DUP-DESC` |
| 51 | Nice to have | 🔵 Low | Repeated paragraphs on the page — 1 paragraph(s) appear more than once. | 1 | moderate | `CONT-DUPLICATE-PARAGRAPHS` |
| 52 | Nice to have | 🔵 Low | No review or rating markup — No aggregateRating/review on the product. | 1 | moderate | `ECOM-REVIEWS` |
| 53 | Nice to have | 🔵 Low | Few specific facts or sources — Few concrete numbers/dates and no outbound sources. | 1 | moderate | `GEO-CITATIONS` |
| 54 | Nice to have | 🔵 Low | Images use older formats — 7 images are JPEG/PNG/GIF without a WebP/AVIF alternative. | 1 | moderate | `IMG-FORMAT` |
| 55 | Nice to have | 🔵 Low | Large image files — 1 image(s) are over 300 KB. | 1 | moderate | `IMG-HEAVY` |
| 56 | Nice to have | 🔵 Low | Large images have no srcset — 1 large image(s) have no srcset. | 1 | moderate | `IMG-RESPONSIVE` |
| 57 | Nice to have | 🔵 Low | Render-blocking scripts in <head> — 1 synchronous script(s) in <head>. | 1 | moderate | `TECH-RENDER-BLOCKING` |

Ask for details on any of these, e.g. *"explain SCHEMA-INVALID-JSON"*. Full evidence, fixes and re-tests are in the JSON report.

## For your information

- **No llms.txt file (optional)** — No /llms.txt file (optional). llms.txt is a proposed convention for giving AI tools a curated map of your site. It's cheap to add, but no major search engine has said it uses it — Google does not — so treat it as optional. ([source](https://llmstxt.org/))
- **AI training crawlers are blocked (policy choice)** — 1 AI training crawler(s) are blocked. Blocking training crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot…) stops your content being used to train models. It does not affect Google Search rankings and is a legitimate choice. ([source](https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers))
- **No map or directions link** — No map embed or directions link found. A map or directions link helps visitors find you. It's a convenience, not a ranking factor. ([source](https://support.google.com/business/answer/7091))

## What's already working

- ✅ Crawlability (robots & sitemaps): robots.txt found
- ✅ Crawlability (robots & sitemaps): Site is crawlable
- ✅ Crawlability (robots & sitemaps): 7 URLs in 1 sitemap file(s)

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

## Sitemaps

- http://127.0.0.1:8765/sitemap.xml — 7 URLs (1 KB)
- Sampled 7 of 7 URLs for status, indexability and canonical.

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

## Pages crawled

| Status | Depth | Words | Issues | URL |
|---:|---:|---:|---:|---|
| 200 | 0 | 131 | 27 | http://127.0.0.1:8765/ |
| 200 | 1 | 592 | 18 | http://127.0.0.1:8765/blog/sourdough-guide |
| 200 | 1 | 15 | 11 | http://127.0.0.1:8765/about |
| 200 | 1 | 87 | 11 | http://127.0.0.1:8765/products/sourdough-loaf |
| 200 | 1 | 18 | 10 | http://127.0.0.1:8765/it/ |
| 200 | 2 | 8 | 5 | http://127.0.0.1:8765/noindex-page |
| 200 | 2 | 87 | 2 | http://127.0.0.1:8765/products/sourdough-loaf?sort=price |
| 404 | 1 | 3 | 0 | http://127.0.0.1:8765/missing |

---
*Automated checks are a starting point. Scores are a heuristic summary, not a Google metric. Confirm structured data with Google's Rich Results Test and real-world speed with PageSpeed Insights / Search Console.*
