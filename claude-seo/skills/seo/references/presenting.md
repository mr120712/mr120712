# How to present results

The reader is usually a business owner, marketer or developer who is **not** an SEO specialist.
They want to know: *how bad is it, what do I fix first, how, and how will I know it worked?*

## Template

```markdown
## SEO check: example.com — 72/100 (C, "fair")
One sentence: what's good, what's holding it back. (Score = weighted summary of automated checks, not a Google metric.)

### Fix these first
**1. Your homepage tells Google not to index it** — 🔴 critical · 5-minute fix
- **What's wrong:** the page has `<meta name="robots" content="noindex">`, so Google removes it from search.
- **Why it matters:** no indexing = no search traffic for this page. *(Google documentation — [source](…))*
- **How to fix:** in WordPress → Settings → Reading, untick "Discourage search engines…". Or remove the tag from the theme header.
- **How to check:** run `/seo technical https://example.com` again — this item should disappear. Then use Search Console → URL Inspection → Request indexing.

**2. …**

### Quick wins (under an hour)
- …
### Bigger projects
- …

### Claude's review
(Your judgement — clearly separate from automated findings. Only include what adds value.)

### Next steps
- I can draft the meta descriptions / JSON-LD / robots.txt for you.
- Export: `/seo report pdf` · Re-check after fixing: `/seo verify`
Full report: `seo-reports/example-com-page-20260101-120000.json`
```

## Rules

- **Lead with impact.** Use the engine's order ("Fix these first" is sorted by impact ÷ effort). Don't reorder unless you have a concrete reason, and say why.
- **Evidence over opinion.** Quote the evidence line from the report (the actual tag, header, URL or count). Show the evidence strength (`Google documentation`, `Web standard`, `Measured best practice`, `Official crawler documentation`, `Heuristic`) and the source link. Don't overstate heuristics as rules: e.g. title length and word counts are rules of thumb, not Google requirements.
- **Plain English.** Define jargon on first use. Prefer "Google can't see this page" to "the URL is non-indexable".
- **Make fixes concrete.** If you can tell the platform (WordPress, Shopify, Wix, Squarespace, Next.js — check the HTML for hints like `wp-content`, `cdn.shopify.com`, `__NEXT_DATA__`), give platform-specific steps. Offer to write the actual code/copy.
- **Always include the re-test.** Every fix gets a "How to check it worked" — usually re-running the same `/seo` command, plus a manual check (curl, Rich Results Test, Search Console).
- **Be honest about limits.** Mention things the automated checks can't measure: real Core Web Vitals (use PageSpeed Insights/CrUX), rankings and traffic (Search Console), backlinks (DataForSEO or another tool), JavaScript rendering (Firecrawl).
- **Don't drown them.** 3–5 detailed fixes, then a compact list. Offer details on request ("explain TECH-CANONICAL-OTHER").
- **Never fabricate** search volumes, rankings, competitor data or "Google confirmed" claims.

## Severity words

| Severity | Say | Meaning |
|---|---|---|
| critical | "stops pages appearing in Google" | fix today |
| high | "seriously limits visibility / rich results" | fix this week |
| medium | "holding you back" | plan it |
| low | "polish" | when convenient |
| info | "for your information / a policy choice" | no action required |
