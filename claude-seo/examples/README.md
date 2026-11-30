# Sample output

Everything here was produced by `python3 tools/generate_docs.py`, which runs the engine against the **demo bakery site** bundled
in `tests/fixtures/site/` (served locally at `http://127.0.0.1:8765/`). The demo site has deliberate problems: a blocked AI search
crawler, broken hreflang, an invalid JSON-LD block, incomplete Product markup, a noindexed page in the sitemap, placeholder text,
a lazy-loaded hero image, a JavaScript-only page and more. Timestamps and timings are fixed so the files are stable.

| File | Command |
|---|---|
| [audit-report.md](audit-report.md) | `/seo audit http://127.0.0.1:8765/` — 8-page crawl with site-wide issues |
| [audit-report.html](audit-report.html) · [.pdf](audit-report.pdf) · [.xlsx](audit-report.xlsx) · [.csv](audit-report.csv) · [.json](audit-report.json) | `/seo report html\|pdf\|xlsx\|csv` exports of the same audit |
| [page-report.md](page-report.md) | `/seo page http://127.0.0.1:8765/` |
| [technical-report.md](technical-report.md) | `/seo technical http://127.0.0.1:8765/` |
| [content-report.md](content-report.md) | `/seo content http://127.0.0.1:8765/blog/sourdough-guide` |
| [schema-report.md](schema-report.md) | `/seo schema http://127.0.0.1:8765/blog/sourdough-guide` — includes drafted JSON-LD |
| [geo-report.md](geo-report.md) | `/seo geo http://127.0.0.1:8765/` — AI crawler access table |
| [ecommerce-report.md](ecommerce-report.md) | `/seo ecommerce http://127.0.0.1:8765/products/sourdough-loaf` |
| [sitemap-report.md](sitemap-report.md) | `/seo sitemap http://127.0.0.1:8765/` |
| [verify-report.md](verify-report.md) | `/seo verify` after fixing the product offer and breadcrumb |

These are the **engine's** reports (what Claude reads). In Claude Code you get a shorter answer written from them, plus Claude's own review.

## What Claude replies

An illustrative answer to `/seo page http://127.0.0.1:8765/`, written from [page-report.md](page-report.md) following
`skills/seo/references/presenting.md`:

> ## SEO check: Acme Bakery home page — 81/100 (B, "good")
> The basics are in good shape (indexable, fast, clear title and description, LocalBusiness markup). What's holding it back:
> Perplexity can't see the site, the language versions are wired up incorrectly, and the hero image loads late.
> *(The score summarises automated checks; it isn't a Google metric.)*
>
> ### Fix these first
> **1. Perplexity's search crawler is blocked** — 🟠 high · 2-minute fix
> - **What's wrong:** `robots.txt` contains `User-agent: PerplexityBot` / `Disallow: /`, so Perplexity can't show or cite your pages.
> - **Why it matters:** PerplexityBot is the crawler Perplexity uses for its search results (Official crawler documentation — [source](https://docs.perplexity.ai/guides/bots)).
>   Note the `GPTBot` block is different: that's OpenAI's *training* crawler, and blocking it is a fine policy choice that doesn't affect ChatGPT search.
> - **How to fix:** delete the two PerplexityBot lines from `robots.txt`.
> - **How to check:** run `/seo geo http://127.0.0.1:8765/` — PerplexityBot should show "✅ allowed".
>
> **2. The language links (hreflang) are broken in three ways** — 🟠 high · 15 minutes
> - **What's wrong:** `en-UK` isn't a valid code (the UK is `GB`), it points to `/uk/` which returns 404, and the Italian page `/it/` doesn't link back to the English one.
> - **Why it matters:** Google ignores hreflang annotations that are invalid or not reciprocal, so it may show the wrong language version (Google documentation — [source](https://developers.google.com/search/docs/specialty/international/localized-versions)).
> - **How to fix:** remove the `en-UK` line (or create a real UK page and use `en-GB`), add `x-default`, and put the same block of `<link rel="alternate" hreflang=…>` tags on `/it/`:
>   ```html
>   <link rel="alternate" hreflang="en" href="http://127.0.0.1:8765/">
>   <link rel="alternate" hreflang="it" href="http://127.0.0.1:8765/it/">
>   <link rel="alternate" hreflang="x-default" href="http://127.0.0.1:8765/">
>   ```
> - **How to check:** `/seo international http://127.0.0.1:8765/` should report no hreflang issues.
>
> **3. The hero image is lazy-loaded** — 🟡 medium · 1-minute fix
> - **What's wrong:** the first image (`/img/hero.jpg`, 450 KB) has `loading="lazy"`, so the browser waits before fetching the largest thing on screen.
> - **Why it matters:** it delays Largest Contentful Paint, a Core Web Vital (Measured best practice — [source](https://web.dev/articles/lcp-lazy-loading)).
> - **How to fix:** remove `loading="lazy"` from that `<img>`, add `fetchpriority="high"`, and compress it to WebP (it should be well under 200 KB).
> - **How to check:** `/seo images http://127.0.0.1:8765/`.
>
> ### Quick wins (under an hour)
> Add alt text to `IMG_1234.jpg` and replace `alt="image"` · add `og:image` · add a favicon · add `defer` to `analytics.js` ·
> add telephone, opening hours and geo to the Bakery markup · turn on gzip/Brotli.
>
> ### Bigger projects
> Move to HTTPS (the demo runs on plain HTTP) · add a bit more useful copy to the home page (131 words) · serve WebP/AVIF images.
>
> ### Claude's review
> The copy is specific and trustworthy (36-hour fermentation, mill 40 km away, since 1998): keep that tone. The page doesn't say
> when you're open or whether you deliver, which is what most local visitors want first. I'd add opening hours near the top
> and a short "Order ahead" call to action.
>
> ### Next steps
> I can write the corrected robots.txt, the hreflang block for both pages, and the completed Bakery JSON-LD.
> Export this with `/seo report pdf`; after fixing, run `/seo verify` to see what changed.
> Full report: `seo-reports/127-0-0-1-page-20260115-100000.json`
