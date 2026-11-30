# AI search readiness check: http://127.0.0.1:8765/

*Generated 2026-01-15T10:00:00Z · open-seo v1.0.0*

## Score: 78/100 (grade C)

`████████████████░░░░` Fair — some issues are holding this back.

| Area | Score | Grade | Issues |
|---|---:|:---:|---:|
| AI search readiness | 78 | C | 2 |

Issues: 0 critical · 1 high · 1 medium · 0 low · 2 informational

## Fix these first (2 of 2)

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

### 2. Organization identity isn't machine-readable

🟡 Medium · **Fix next** · effort: quick · `GEO-ENTITY`

**What we found:** The home page doesn't describe the organisation in structured data with sameAs profile links.

**Evidence:**
- `Types found: Bakery, PostalAddress`
- `sameAs present: no`

**Why it matters:** Organization (or Person) markup with name, logo, url and sameAs links to your official profiles helps search engines and AI systems recognise who you are and connect your brand to the right knowledge-graph entity.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/structured-data/organization)*

**How to fix:** Add Organization JSON-LD to the home page with name, url, logo and sameAs (LinkedIn, Wikipedia/Wikidata, social profiles).

**How to check it worked:** Rich Results Test / validator.schema.org detects Organization with sameAs.

## For your information

- **No llms.txt file (optional)** — No /llms.txt file (optional). llms.txt is a proposed convention for giving AI tools a curated map of your site. It's cheap to add, but no major search engine has said it uses it — Google does not — so treat it as optional. ([source](https://llmstxt.org/))
- **AI training crawlers are blocked (policy choice)** — 1 AI training crawler(s) are blocked. Blocking training crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot…) stops your content being used to train models. It does not affect Google Search rankings and is a legitimate choice. ([source](https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers))

## What's already working

- ✅ AI search readiness: 131 words available without JavaScript
- ✅ AI search readiness: 1 H2/H3, 1 lists, 0 tables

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
