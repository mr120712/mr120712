# International SEO guide

Docs: https://developers.google.com/search/docs/specialty/international/localized-versions

- **hreflang** tells Google which language/region version to show. Each version must list *all* versions **including itself**, and every listed page must link back (return links).
- Codes: ISO 639-1 language (`en`, `it`, `pt`) optionally + ISO 3166-1 alpha-2 region (`en-GB`, `pt-BR`). Common mistakes: `en-UK` (should be `en-GB`), `es-LA` (not a region), underscores (`en_US`), region without language (`GB`).
- Add `x-default` for the fallback/language selector page.
- hreflang URLs must be the **canonical, 200, indexable** URL of each version. Don't canonicalise all languages to one version.
- Implement in HTML `<link rel="alternate">`, HTTP headers (for PDFs) or XML sitemaps — pick one method and keep it consistent.
- `<html lang>` should match the page's language. Don't auto-redirect by IP/Accept-Language without a way to switch; Googlebot mostly crawls from the US.
- URL structure: ccTLDs (`example.it`), subdomains (`it.example.com`) or subfolders (`example.com/it/`) all work; subfolders are simplest to maintain.
