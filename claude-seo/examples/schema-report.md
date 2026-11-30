# Structured data check: http://127.0.0.1:8765/blog/sourdough-guide

*Generated 2026-01-15T10:00:00Z · open-seo v1.0.0*

## Score: 76/100 (grade C)

`███████████████░░░░░` Fair — some issues are holding this back.

| Area | Score | Grade | Issues |
|---|---:|:---:|---:|
| Structured data | 76 | C | 4 |

Issues: 0 critical · 1 high · 0 medium · 3 low · 0 informational

## Fix these first (4 of 4)

Ordered by impact ÷ effort: the biggest wins for the least work come first.

### 1. Structured data contains a JSON syntax error

🟠 High · **Fix now** · effort: quick · `SCHEMA-INVALID-JSON`

**What we found:** A JSON-LD block could not be parsed, so search engines ignore it.

**Evidence:**
- `Illegal trailing comma before end of object at line 1 col 129: …Sourdough","datePublished":"2026-03-01",}…`

**Why it matters:** Search engines discard a JSON-LD block that isn't valid JSON, so none of its markup counts.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/structured-data/sd-policies)*

**How to fix:** Fix the syntax error shown in the evidence (often a trailing comma, unescaped quote or template variable).

**How to check it worked:** Paste the block into https://validator.schema.org/ — it should parse with no errors.

### 2. No BreadcrumbList markup on an inner page

🔵 Low · **Nice to have** · effort: quick · `SCHEMA-BREADCRUMB`

**What we found:** Inner page without BreadcrumbList markup.

**Evidence:**
- `URL depth: 2 segments`

**Why it matters:** Breadcrumb markup lets Google show a readable path instead of a raw URL in results and helps it understand site hierarchy.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb)*

**How to fix:** Add BreadcrumbList JSON-LD matching the visible breadcrumb trail.

**How to check it worked:** Rich Results Test detects 'Breadcrumbs'.

### 3. Structured data type no longer gets rich results

🔵 Low · **Nice to have** · effort: quick · `SCHEMA-DEPRECATED`

**What we found:** Some markup no longer produces rich results.

**Evidence:**
- `HowTo: HowTo rich results were removed in 2023.`

**Why it matters:** Google retired HowTo rich results and limited FAQ rich results to authoritative government and health sites in 2023. The markup is harmless but won't produce rich results.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/blog/2023/08/howto-faq-changes)*

**How to fix:** Keep it only if it's cheap to maintain; don't expect rich results from it. Put effort into types that still qualify.

**How to check it worked:** No action needed to verify.

### 4. This page type could use more specific structured data

🔵 Low · **Nice to have** · effort: moderate · `SCHEMA-SUGGEST`

**What we found:** Looks like an article page; consider adding: Article.

**Evidence:**
- `Page type guess: article`
- `Existing types: HowTo`

**Why it matters:** Based on the page content, a more specific Schema.org type would describe it better and may unlock rich results.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/structured-data/search-gallery)*

**How to fix:** Add the suggested type(s). `/seo schema <url>` will draft JSON-LD using what's on the page.

**How to check it worked:** Rich Results Test detects the new item(s).

## What's already working

- ✅ Structured data: Found: HowTo
- ✅ Structured data: No required properties missing

## Suggested structured data (draft)

Starting points generated from what's on the page. Replace every `<…>` placeholder with real, visible information before publishing, then test it.

**Article**

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Article",
  "headline": "How to make sourdough bread at home",
  "image": [
    "<https://… image URL>"
  ],
  "datePublished": "<YYYY-MM-DD>",
  "dateModified": "<YYYY-MM-DD>",
  "author": [
    {
      "@type": "Person",
      "name": "<Author name>",
      "url": "<https://… author page>"
    }
  ]
}
</script>
```

**BreadcrumbList**

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  "itemListElement": [
    {
      "@type": "ListItem",
      "position": 1,
      "name": "Home",
      "item": "http://127.0.0.1:8765/"
    },
    {
      "@type": "ListItem",
      "position": 2,
      "name": "Blog",
      "item": "http://127.0.0.1:8765/blog"
    },
    {
      "@type": "ListItem",
      "position": 3,
      "name": "How to make sourdough bread at home"
    }
  ]
}
</script>
```

Structured data types found: HowTo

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
