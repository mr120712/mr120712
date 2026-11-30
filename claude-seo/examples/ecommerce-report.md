# E-commerce SEO check: http://127.0.0.1:8765/products/sourdough-loaf

*Generated 2026-01-15T10:00:00Z · open-seo v1.0.0*

## Score: 79/100 (grade C)

`████████████████░░░░` Fair — some issues are holding this back.

| Area | Score | Grade | Issues |
|---|---:|:---:|---:|
| E-commerce | 79 | C | 3 |

Issues: 0 critical · 1 high · 0 medium · 2 low · 0 informational

## Fix these first (3 of 3)

Ordered by impact ÷ effort: the biggest wins for the least work come first.

### 1. Product offer data is incomplete

🟠 High · **Fix now** · effort: quick · `ECOM-OFFER`

**What we found:** Offer is missing: priceCurrency, availability.

**Evidence:**
- `Missing offers.priceCurrency`
- `Missing offers.availability`

**Why it matters:** Merchant listings need price, currency and availability to show; missing values make the item ineligible.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing)*

**How to fix:** Add offers.price, offers.priceCurrency and offers.availability (e.g. https://schema.org/InStock), matching the visible price.

**How to check it worked:** Rich Results Test shows a valid 'Merchant listing'.

### 2. Product page has no breadcrumb

🔵 Low · **Nice to have** · effort: quick · `ECOM-BREADCRUMB`

**What we found:** No BreadcrumbList on this product page.

**Evidence:**
- `No BreadcrumbList structured data`

**Why it matters:** Breadcrumbs help shoppers move up to the category and help Google understand your catalogue structure.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb)*

**How to fix:** Add a visible breadcrumb trail and matching BreadcrumbList JSON-LD.

**How to check it worked:** Rich Results Test detects 'Breadcrumbs'.

### 3. No review or rating markup

🔵 Low · **Nice to have** · effort: moderate · `ECOM-REVIEWS`

**What we found:** No aggregateRating/review on the product.

**Evidence:**
- `Product without aggregateRating or review`

**Why it matters:** Review stars can make a listing stand out. Only mark up genuine reviews shown on the page.
*Evidence strength: Google documentation — [source](https://developers.google.com/search/docs/appearance/structured-data/review-snippet)*

**How to fix:** If you collect real reviews, add aggregateRating/review to the Product markup.

**How to check it worked:** Rich Results Test detects 'Review snippets'.

## Suggested structured data (draft)

Starting points generated from what's on the page. Replace every `<…>` placeholder with real, visible information before publishing, then test it.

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
      "name": "Products",
      "item": "http://127.0.0.1:8765/products"
    },
    {
      "@type": "ListItem",
      "position": 3,
      "name": "Country Sourdough Loaf"
    }
  ]
}
</script>
```

Structured data types found: Offer, Product

## Page facts

| | |
|---|---|
| URL | http://127.0.0.1:8765/products/sourdough-loaf |
| HTTP status | 200 |
| Response time | 42 ms to first byte, 58 ms total |
| Title | Country Sourdough Loaf 800g ¦ Acme Bakery |
| Meta description | Our signature country sourdough: 800g, 36-hour fermentation, crisp crust and open crumb. Baked fresh every morning in Springfield. |
| H1 | Country Sourdough Loaf |
| Canonical | http://127.0.0.1:8765/products/sourdough-loaf |
| Language | en |
| Indexable | yes |
| Words | 87 |
| Links | 3 internal, 0 external |
| Images | 1 |
| HTML size | 1.6 KB |

---
*Automated checks are a starting point. Scores are a heuristic summary, not a Google metric. Confirm structured data with Google's Rich Results Test and real-world speed with PageSpeed Insights / Search Console.*
