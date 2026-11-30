# Content quality check: http://127.0.0.1:8765/blog/sourdough-guide

*Generated 2026-01-15T10:00:00Z · open-seo v1.0.0*

## Score: 78/100 (grade C)

`████████████████░░░░` Fair — some issues are holding this back.

| Area | Score | Grade | Issues |
|---|---:|:---:|---:|
| Content quality | 78 | C | 6 |

Issues: 0 critical · 0 high · 1 medium · 5 low · 0 informational

## Fix these first (5 of 6)

Ordered by impact ÷ effort: the biggest wins for the least work come first.

### 1. Few internal links

🟡 Medium · **Fix next** · effort: moderate · `CONT-INTERNAL-LINKS`

**What we found:** Only 2 unique internal link(s).

**Evidence:**
- `Internal links: 2`

**Why it matters:** Internal links help Google discover pages and understand how they relate; they also keep visitors moving through the site.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/crawling-indexing/links-crawlable)*

**How to fix:** Link to related pages, categories and next steps using descriptive anchor text.

**How to check it worked:** Re-run `/seo page http://127.0.0.1:8765/blog/sourdough-guide`; the internal link count should rise.

### 2. Heading levels are skipped

🔵 Low · **Nice to have** · effort: quick · `CONT-HEADING-SKIP`

**What we found:** 1 jump(s) in heading levels.

**Evidence:**
- `H2 → H4 (“Feeding schedule”)`

**Why it matters:** Jumping from H2 to H4 breaks the outline that screen readers (and machines summarising your page) use to understand structure.
*Evidence strength: Web standard — [source](https://www.w3.org/WAI/tutorials/page-structure/headings/)*

**How to fix:** Use headings in order (H1 → H2 → H3) to reflect the real structure; style them with CSS instead of picking levels by size.

**How to check it worked:** Re-run `/seo page http://127.0.0.1:8765/blog/sourdough-guide`; this item should be gone.

### 3. Walls of text

🔵 Low · **Nice to have** · effort: quick · `CONT-LONG-PARAGRAPHS`

**What we found:** 1 paragraph(s) over 150 words.

**Evidence:**
- `188 words: “To keep a starter healthy you feed it equal weights of flour and water, keep it somewhere …”`

**Why it matters:** Most visitors scan. Very long paragraphs hide key information and are hard to quote in search snippets and AI answers.
*Evidence strength: Heuristic — [source](https://www.nngroup.com/articles/how-users-read-on-the-web/)*

**How to fix:** Split paragraphs over ~120 words, lead with the key point, and use subheadings and lists.

**How to check it worked:** Re-run `/seo content http://127.0.0.1:8765/blog/sourdough-guide`.

### 4. No visible author or publisher information

🔵 Low · **Nice to have** · effort: quick · `CONT-NO-AUTHOR`

**What we found:** No author byline was detected on this article.

**Evidence:**
- `No author meta, byline or Article.author found`

**Why it matters:** Google asks 'Who created the content?' as part of judging helpful, trustworthy content. Bylines and author pages help readers trust the page.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/fundamentals/creating-helpful-content#who)*

**How to fix:** Add a byline linking to an author bio for articles, and clear 'About' / contact information for the business.

**How to check it worked:** Re-run `/seo content http://127.0.0.1:8765/blog/sourdough-guide`.

### 5. No publish or update date on an article

🔵 Low · **Nice to have** · effort: quick · `CONT-NO-DATE`

**What we found:** No publish/updated date was detected.

**Evidence:**
- `No <time>, article:published_time or datePublished`

**Why it matters:** Dates help readers judge freshness. Google can use a visible date (and datePublished/dateModified in structured data) in results.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/publication-dates)*

**How to fix:** Show the publish date and 'last updated' date near the title, and mirror them in Article structured data.

**How to check it worked:** Re-run `/seo content http://127.0.0.1:8765/blog/sourdough-guide`.

## Everything else

| # | Priority | Severity | Issue | Pages | Effort | ID |
|---:|---|---|---|---:|---|---|
| 6 | Nice to have | 🔵 Low | Repeated paragraphs on the page — 1 paragraph(s) appear more than once. | 1 | moderate | `CONT-DUPLICATE-PARAGRAPHS` |

Ask for details on any of these, e.g. *"explain CONT-DUPLICATE-PARAGRAPHS"*. Full evidence, fixes and re-tests are in the JSON report.

## What's already working

- ✅ Content quality: H1: How to make sourdough bread at home
- ✅ Content quality: 592 words
- ✅ Content quality: Flesch 64, 24 words/sentence

## Page facts

| | |
|---|---|
| URL | http://127.0.0.1:8765/blog/sourdough-guide |
| HTTP status | 200 |
| Response time | 42 ms to first byte, 58 ms total |
| Title | The Complete Guide to Sourdough Bread at Home (2026) |
| Meta description | Short desc. |
| H1 | How to make sourdough bread at home |
| Canonical | http://127.0.0.1:8765/blog/sourdough-guide |
| Language | en |
| Indexable | yes |
| Words | 592 |
| Links | 2 internal, 0 external |
| Images | 0 |
| HTML size | 4.1 KB |

---
*Automated checks are a starting point. Scores are a heuristic summary, not a Google metric. Confirm structured data with Google's Rich Results Test and real-world speed with PageSpeed Insights / Search Console.*
