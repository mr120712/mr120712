# Structured data guide

Use JSON-LD in a `<script type="application/ld+json">` tag (Google's recommended format).
Docs: https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data
Gallery of supported rich results (required/recommended properties): https://developers.google.com/search/docs/appearance/structured-data/search-gallery

## Turning drafts into finished markup

The report's "Suggested structured data" contains drafts with `<placeholders>`. To finish them:

1. **Only mark up what's visible on the page** (Google's policy). Don't add reviews, prices or FAQs that users can't see.
2. Fill placeholders from the page itself (WebFetch it) — name, address, phone, prices, dates, author. Ask the user for anything not on the page (e.g. `sameAs` profile URLs, logo URL).
3. Use absolute URLs, ISO 8601 dates (`2026-03-01` or `2026-03-01T09:00:00+01:00`), ISO 4217 currencies (`EUR`), and schema.org enum URLs for availability (`https://schema.org/InStock`).
4. Prefer one `@graph` per page linking entities with `@id` (e.g. `"publisher": {"@id": "https://example.com/#org"}`) when there are several items.
5. Tell the user where to paste it (theme header, CMS SEO plugin field, Next.js `<script>` in the page component) and to test with:
   - Rich Results Test: https://search.google.com/test/rich-results
   - Schema Markup Validator: https://validator.schema.org/

## Which type for which page

| Page | Type(s) | Required for rich results (Google) |
|---|---|---|
| Home page | `Organization` (or `LocalBusiness` subtype) + `WebSite` | none required; add name, url, logo, sameAs |
| Article / blog post | `Article` / `BlogPosting` / `NewsArticle` | none required; recommended headline, image, datePublished, dateModified, author |
| Product | `Product` with `Offer` | name + one of offers/review/aggregateRating; merchant listings need price, priceCurrency |
| Local business | `LocalBusiness` or subtype (`Restaurant`, `Dentist`, …) | name, address |
| Inner pages | `BreadcrumbList` | itemListElement with position + name (+ item except last) |
| Event | `Event` | name, startDate, location |
| Recipe | `Recipe` | name, image |
| Video | `VideoObject` | name, thumbnailUrl, uploadDate |
| Job | `JobPosting` | title, description, datePosted, hiringOrganization, jobLocation |
| Software | `SoftwareApplication` | name, offers.price, aggregateRating or review |

## Things that changed (don't promise these)

- **FAQPage** rich results: since Aug 2023 only for well-known, authoritative government and health sites.
- **HowTo** rich results: removed (2023).
- **Sitelinks search box** (`WebSite` + `SearchAction`): retired Nov 2024; markup is ignored.
Structured data is still useful for machines to understand the page even when no rich result is shown — say that, without overselling.
