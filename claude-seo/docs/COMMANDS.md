# Command reference

In Claude Code type `/seo <command> …` (personal skill) or `/seo:<command> …` (plugin).
Outside Claude Code the same commands run as `python3 skills/seo/scripts/seo.py <command> …`.

## Analysis commands

| Command | Scope | Areas scored | Extra network requests |
|---|---|---|---|
| `audit <site>` | crawl (default 30 pages) | all areas + site-wide checks | robots.txt, sitemaps (≤15 URLs sampled), every crawled page, ≤8 resources per page |
| `page <url>` | one page | technical, content, schema, images, AI search; local/e-commerce/international when the page shows signals | images, canonical target, hreflang alternates, robots.txt, llms.txt |
| `technical <url>` | one page | technical, crawlability; international when hreflang exists | http:// variant, canonical target, robots.txt |
| `content <url>` | one page | content | none |
| `schema <url>` | one page | structured data | none |
| `images <url>` | one page | images | HEAD/range request per image (≤25) |
| `geo <url>` | one page | AI search readiness | robots.txt, llms.txt |
| `local <url>` | one page | local (always) | none |
| `ecommerce <url>` | one page | e-commerce (always) | none |
| `international <url>` (`intl`, `hreflang`) | one page | international (always) | each hreflang alternate |
| `sitemap <site>` (`robots`) | site | crawlability | robots.txt, all sitemap files, sample of listed URLs |

### Common options

| Option | Meaning |
|---|---|
| `--max-pages N` | (audit) crawl limit, default 30 |
| `--top N` | how many fixes are explained in full (default 5) |
| `--export pdf\|xlsx\|html\|csv\|md` | also write that format next to the JSON (repeatable) |
| `--json` | print the full JSON instead of Markdown |
| `--out-dir DIR` / `--no-save` | where JSON reports go (default `./seo-reports`, or `$SEO_REPORT_DIR`) / don't save |
| `--fetcher auto\|urllib\|firecrawl` | how pages are fetched (see INTEGRATIONS.md) |
| `--no-network-checks` | skip image-size, canonical-target and hreflang-alternate requests |
| `--max-resource-checks N` | cap on those extra requests per page (default 25) |
| `--html-file FILE` | analyse saved HTML instead of fetching (offline; network checks are skipped) |
| `--dataforseo` | (page commands) add DataForSEO On-Page data — paid |
| `--fail-under SCORE` | exit with status 2 if the overall score is lower (CI) |
| `--quiet` | (audit) no progress on stderr |

## Follow-up commands

| Command | What it does |
|---|---|
| `verify [old.json] [new.json]` | With one file: re-runs the same command on the same target and compares. With two: compares them. Shows score change, fixed, improved (fewer pages affected), still open, new. In Claude Code, `/seo verify` alone uses your newest report. |
| `export <report.json> --format pdf\|xlsx\|html\|csv\|md [-o out]` | Convert a saved report. In Claude Code: `/seo report pdf`. |
| `serp "<keyword>" [--location 2840] [--language en] [--device desktop\|mobile] [--domain example.com]` | Live Google results via DataForSEO. |
| `backlinks <domain>` | Backlink summary via DataForSEO. |
| `checks` | List every check, its default severity, evidence strength and source. |
| `doctor` | Check Python version, optional libraries, API keys and network. |

## Examples

```text
/seo audit https://example.com --max-pages 100
/seo page https://example.com/pricing
/seo technical example.com
/seo content https://example.com/blog/how-to-choose-running-shoes
/seo schema https://example.com/products/trail-shoe
/seo geo https://example.com
/seo sitemap https://example.com
/seo local https://example.com/contact
/seo international https://example.com/en-gb/
/seo verify
/seo report pdf
/seo serp "trail running shoes" --location 2826 --domain example.com
```

## Exit codes

`0` success · `1` usage or integration error · `2` score below `--fail-under`.
