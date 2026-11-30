# E-commerce guide

- **Product markup** on every product page: `Product` with `offers` (price, priceCurrency, availability, url), image, description, brand, sku/gtin; `aggregateRating`/`review` only for genuine on-page reviews.
  Product snippets: https://developers.google.com/search/docs/appearance/structured-data/product · Merchant listings: https://developers.google.com/search/docs/appearance/structured-data/merchant-listing
- **Google Merchant Center** free listings can show products in Shopping without ads — mention it if the store isn't using it.
- **Faceted navigation** (filters/sorting): canonicalise or avoid crawlable infinite combinations; keep valuable filtered pages (e.g. "red running shoes") as real indexable landing pages with unique content.
  https://developers.google.com/search/docs/crawling-indexing/crawling-managing-faceted-navigation
- **Out-of-stock**: keep the page live (200) with `availability: OutOfStock` if it's coming back; 301 to the closest alternative if discontinued.
- **Category pages** need a short, useful intro and good internal links; they often rank better than individual products for broad terms.
- **Unique product descriptions**: manufacturer copy is duplicated across every retailer — add your own details, photos, sizing, FAQs.
- **Breadcrumbs** (visible + BreadcrumbList) help both shoppers and Google understand the catalogue.
