# Sitemap & robots.txt check: http://127.0.0.1:8765/

*Generated 2026-01-15T10:00:00Z · open-seo v1.0.0*

## Score: 72/100 (grade C)

`██████████████░░░░░░` Fair — some issues are holding this back.

| Area | Score | Grade | Issues |
|---|---:|:---:|---:|
| Crawlability (robots & sitemaps) | 72 | C | 4 |

Issues: 0 critical · 1 high · 1 medium · 2 low · 0 informational

## Fix these first (4 of 4)

Ordered by impact ÷ effort: the biggest wins for the least work come first.

### 1. Sitemap lists URLs that shouldn't be indexed

🟠 High · **Fix next** · effort: moderate · `SITEMAP-BAD-URLS`

**What we found:** 3 of 7 sampled sitemap URLs aren't clean, indexable 200 pages.

**Evidence:**
- `http://127.0.0.1:8765/missing → HTTP 404`
- `http://127.0.0.1:8765/old-page → redirects (301) to http://127.0.0.1:8765/about`
- `http://127.0.0.1:8765/noindex-page → noindex`

**Why it matters:** Google says sitemaps should only list canonical URLs you want in search. Listing redirects, errors, noindex or non-canonical URLs wastes crawl time and weakens trust in the sitemap.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)*

**How to fix:** Only include final, 200-status, indexable, self-canonical URLs. Regenerate the sitemap after fixing.

**How to check it worked:** Re-run `/seo sitemap <url>`; the sampled URLs should all be 200 and indexable.

### 2. robots.txt blocks CSS or JavaScript

🟡 Medium · **Fix next** · effort: quick · `ROBOTS-BLOCKS-ASSETS`

**What we found:** Rendering resources are blocked for Googlebot.

**Evidence:**
- `Disallow: /*.js$`

**Why it matters:** Google renders pages like a browser. If CSS/JS is blocked it may see a broken page and misjudge mobile-friendliness and content.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)*

**How to fix:** Remove Disallow rules matching .css/.js files or asset folders.

**How to check it worked:** Re-run `/seo page http://127.0.0.1:8765/`; no blocked assets should be listed.

### 3. robots.txt contains lines crawlers ignore

🔵 Low · **Nice to have** · effort: quick · `ROBOTS-INVALID`

**What we found:** 1 unsupported/invalid line(s).

**Evidence:**
- `Noindex: /staff`

**Why it matters:** Unsupported or malformed lines (like `Noindex:`, which Google stopped supporting in 2019) do nothing and can give a false sense of control.
*Evidence strength: Web standard — [source](https://www.rfc-editor.org/rfc/rfc9309.html)*

**How to fix:** Remove unsupported lines; use the robots meta tag or X-Robots-Tag header for noindex.

**How to check it worked:** Re-run `/seo page http://127.0.0.1:8765/`; this item should be gone.

### 4. lastmod dates are missing, invalid or unreliable

🔵 Low · **Nice to have** · effort: quick · `SITEMAP-LASTMOD`

**What we found:** lastmod values look unreliable.

**Evidence:**
- `1 lastmod date(s) in the future, e.g. 2031-01-01`

**Why it matters:** Google uses <lastmod> only if it is consistently accurate. Missing, future or identical-everywhere dates teach it to ignore the field.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap#additional-notes-about-xml-sitemaps)*

**How to fix:** Set lastmod to the date the page's main content last changed, in W3C format (YYYY-MM-DD).

**How to check it worked:** Re-run `/seo sitemap <url>`.

## What's already working

- ✅ Crawlability (robots & sitemaps): robots.txt found
- ✅ Crawlability (robots & sitemaps): Site is crawlable
- ✅ Crawlability (robots & sitemaps): 7 URLs in 1 sitemap file(s)

## Sitemaps

- http://127.0.0.1:8765/sitemap.xml — 7 URLs (1 KB)
- Sampled 7 of 7 URLs for status, indexability and canonical.

---
*Automated checks are a starting point. Scores are a heuristic summary, not a Google metric. Confirm structured data with Google's Rich Results Test and real-world speed with PageSpeed Insights / Search Console.*
