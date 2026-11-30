# Optional integrations

All are optional. The engine works with zero accounts and zero Python packages.

## Firecrawl — JavaScript rendering
- Get a key at https://www.firecrawl.dev/ and set `FIRECRAWL_API_KEY`.
- `--fetcher auto` (default): plain HTTP; if the raw HTML looks like an empty JavaScript shell, a rendered copy is fetched from Firecrawl and compared (finding `TECH-JS-DEPENDENT`).
- `--fetcher firecrawl`: always analyse the rendered page (useful for SPAs). Status codes/headers then come from Firecrawl's metadata; redirect chains and TTFB aren't measured.
- Self-hosted Firecrawl: set `FIRECRAWL_API_URL` (default `https://api.firecrawl.dev/v2/scrape`).

## DataForSEO — SERPs, backlinks, on-page data (paid, per request)
- Set `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` (API credentials from https://app.dataforseo.com/).
- `seo.py serp "keyword" --location 2840 --language en --domain example.com` → live Google top 10 + SERP features + your position.
  Common location codes: 2840 US, 2826 UK, 2124 Canada, 2036 Australia, 2380 Italy, 2276 Germany, 2250 France, 2724 Spain.
- `seo.py backlinks example.com` → backlinks, referring domains, rank, spam score.
- `seo.py page <url> --dataforseo` → adds DataForSEO's On-Page summary (onpage_score, timings, failed checks).
- **Always tell the user it costs money (fractions of a cent to a few cents per call) before running it**, and show `cost_usd` from the output.

## Reports
- `pip install openpyxl reportlab` (or run the installer with `--with-reports`) enables `--export xlsx` and `--export pdf`.
- HTML (`--export html`) needs nothing and prints nicely to PDF from any browser.

## Environment variables
| Variable | Purpose |
|---|---|
| `SEO_REPORT_DIR` | where JSON reports go (default `./seo-reports`) |
| `SEO_USER_AGENT` | override the crawler user agent |
| `SEO_TIMEOUT` | request timeout in seconds (default 20) |
| `SEO_ACCEPT_LANGUAGE` | Accept-Language header (default `en;q=0.9,*;q=0.5`) |
| `SEO_FETCHER` | default fetcher: auto, urllib, firecrawl |
