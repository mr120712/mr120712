# /seo — plain-English SEO audits for Claude Code

An open source Claude Code skill/plugin that turns SEO analysis into a short, prioritised to-do list anyone can act on.

```text
/seo audit https://example.com
/seo page https://example.com/pricing
/seo schema https://example.com/blog/my-post
/seo technical · /seo content · /seo geo · /seo sitemap · /seo images · /seo local · /seo ecommerce · /seo international
```

Every report gives you:

- **A clear score** (0–100, A–F) overall and per area, so you know how bad it is.
- **Prioritised fixes** ranked by impact ÷ effort ("Fix now", "Fix next", "Nice to have").
- **Plain-English explanations** of what's wrong, no jargon required.
- **Evidence** for every issue: the actual tag, header, URL or count it found, plus *why it matters* with a source
  link and how strong that source is (Google documentation, web standard, measured best practice, or heuristic).
- **A re-test** for every fix, and `/seo verify` to show exactly what got fixed since last time.

It checks technical SEO, content quality, Schema.org structured data, images, local SEO, e-commerce, international/hreflang,
robots.txt and sitemaps, and **AI search readiness** (whether ChatGPT search, Perplexity, Claude, Copilot and Google's AI
features can reach, read and quote you).

The analysis engine is pure Python (3.9+, standard library only — **no pip installs, no accounts, no API keys**).
Claude runs it, then adds the judgement a checklist can't: search intent, helpfulness, E-E-A-T, rewrites and ready-to-paste fixes.
Optional extras: **Firecrawl** for JavaScript-rendered pages, **DataForSEO** for live SERPs/backlinks, **PDF/Excel** reports.

> 📄 See real output from the bundled demo site in [`examples/`](examples/) — e.g. [a full site audit](examples/audit-report.md),
> [an AI-search check](examples/geo-report.md), the [HTML](examples/audit-report.html), [PDF](examples/audit-report.pdf) and
> [Excel](examples/audit-report.xlsx) exports, and [what Claude's answer looks like](examples/README.md#what-claude-replies).

---

## Install

You need [Claude Code](https://code.claude.com/docs) and Python 3.9+ (`python3 --version`).

### Option A — personal skill (recommended): gives you `/seo audit …`

**macOS / Linux**
```bash
git clone <this-repo-url> claude-seo
cd claude-seo
./install.sh                    # add --with-reports for PDF/Excel export
```

**Windows (PowerShell)**
```powershell
git clone <this-repo-url> claude-seo
cd claude-seo
powershell -ExecutionPolicy Bypass -File .\install.ps1     # add -WithReports for PDF/Excel export
```

This copies `skills/seo` to `~/.claude/skills/seo` (Windows: `%USERPROFILE%\.claude\skills\seo`). Restart Claude Code and type `/seo help`.

Other options: `--project <dir>` / `-Project <dir>` installs into one project only (`<dir>/.claude/skills/seo`, commit it to share
with your team); `--dry-run` / `-DryRun` shows what would happen; `--force` / `-Force` replaces an existing `seo` skill (a backup is kept).

### Option B — Claude Code plugin: gives you `/seo:audit …`

Claude Code namespaces plugin commands, so as a plugin the commands are `/seo:audit`, `/seo:page`, `/seo:schema`, … (or `/seo:seo audit …`).

```bash
./install.sh --plugin           # Windows: .\install.ps1 -Plugin
```

or by hand, inside Claude Code:

```text
/plugin marketplace add <path-or-github-owner/repo>
/plugin install seo@open-seo
```

### Uninstall

```bash
./uninstall.sh                  # personal skill   (--plugin for the plugin, --all for both)
```
```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1      # -Plugin / -All
```

The uninstaller only removes what the installer created (it checks for a `.open-seo` marker) and never touches your saved reports.

---

## Use it

| Command | What you get |
|---|---|
| `/seo audit https://example.com` | Crawls up to 30 pages (`--max-pages 200` for more) and audits everything, plus site-wide issues: duplicate titles, broken internal links, sitemap problems, deep pages. |
| `/seo page <url>` | Every check on one page. |
| `/seo technical <url>` | Status codes, redirects, HTTPS/HSTS, mixed content, noindex/robots, canonical, title/description, viewport, lang, speed signals, compression, render-blocking scripts, JavaScript dependence, robots.txt. |
| `/seo content <url>` | Headings, depth, readability, keyword stuffing, duplication, placeholder text, author/date, internal links and anchor text — plus Claude's review of intent, helpfulness and E-E-A-T, with rewrites. |
| `/seo schema <url>` | Validates JSON-LD against Google's required/recommended properties, flags retired rich results, and drafts the markup you're missing for Claude to finish. |
| `/seo images <url>` | Alt text, width/height (layout shift), lazy-loading (and the hero image that shouldn't be), file size, WebP/AVIF, srcset, broken images. |
| `/seo geo <url>` | AI search readiness: which AI crawlers robots.txt allows (search vs. training bots), content visible without JavaScript, snippet controls, answer-first structure, facts and citations, Organization/sameAs. |
| `/seo local <url>` | LocalBusiness markup, visible name/address/phone, tap-to-call, maps. |
| `/seo ecommerce <url>` | Product + Offer markup (price, currency, availability), reviews, breadcrumbs, faceted URLs. |
| `/seo international <url>` | hreflang codes, self-reference, x-default, return links, broken alternates, `lang` mismatches. |
| `/seo sitemap <site>` | robots.txt rules and XML sitemaps (indexes, limits, lastmod, foreign hosts, duplicates) plus a sample of listed URLs checked for errors, redirects, noindex and canonical mismatches. |
| `/seo verify` | Re-runs your last check and shows **fixed / improved / still open / new**, with the score change. |
| `/seo report pdf` | Exports the latest report as PDF, `xlsx`, `html` or `csv`. |
| `/seo serp "keyword" --domain example.com` | Live Google top 10 and your position (DataForSEO, optional). |
| `/seo backlinks example.com` | Backlink summary (DataForSEO, optional). |

Just pasting a URL also works: `/seo https://example.com` runs an audit; a deeper URL runs a page check.
Every run saves a JSON report to `./seo-reports/` so you can compare later. Full reference: [docs/COMMANDS.md](docs/COMMANDS.md).

### Example conversation

```text
> /seo page https://acme-bakery.example/

## SEO check: acme-bakery.example — 81/100 (B, "good")
Solid basics; a blocked AI crawler and broken hreflang are the main things holding it back.

### Fix these first
1. PerplexityBot is blocked in robots.txt — 🟠 high · 2-minute fix
   What's wrong: robots.txt has `User-agent: PerplexityBot / Disallow: /`, so Perplexity can't show or cite you.
   Why it matters: Perplexity documents PerplexityBot as the crawler for its search results. (Official crawler documentation)
   How to fix: delete those two lines (GPTBot can stay blocked: that's training only).
   How to check: /seo geo https://acme-bakery.example/ → PerplexityBot shows "allowed".
2. …
```

---

## How it works

```
/seo <command> <url>
   │
   ├─ Claude reads skills/seo/SKILL.md (routing, workflow, answer format)
   ├─ runs  python3 skills/seo/scripts/seo.py <command> <url>     ← deterministic engine, stdlib only
   │     fetch (urllib, records redirects/headers/timing) → parse HTML → robots.txt/sitemaps
   │     → check modules → findings (from catalog.py: why / source / fix / verify) → score → prioritise
   │     → Markdown on stdout + JSON in ./seo-reports/
   └─ adds expert review using skills/seo/references/*.md, then answers in plain English
```

- **Checks** live in `skills/seo/scripts/seo_toolkit/checks/`. Their wording, evidence source, fix and re-test live in one
  catalog ([docs/CHECKS.md](docs/CHECKS.md) lists all of them).
- **Scoring** is transparent and simple: each area starts at 100 and loses points per issue by severity, scaled by how many pages
  are affected; the overall score is a weighted average; any critical issue caps the score at 69. See [docs/SCORING.md](docs/SCORING.md).
- **Honesty rules**: heuristics are labelled as heuristics; training-crawler blocks are reported as a policy choice, not a penalty;
  `llms.txt` is "optional"; retired rich results (HowTo, most FAQ, sitelinks search box) are flagged as such.

You can also use the engine without Claude:

```bash
python3 skills/seo/scripts/seo.py audit https://example.com --export html --export xlsx
python3 skills/seo/scripts/seo.py technical https://example.com --json
python3 skills/seo/scripts/seo.py page https://example.com --fail-under 80     # exit code 2 in CI if the score drops
python3 skills/seo/scripts/seo.py checks                                        # list every check
python3 skills/seo/scripts/seo.py doctor                                        # check optional deps / API keys
```

## Optional services

| Service | Enables | Setup |
|---|---|---|
| [Firecrawl](https://www.firecrawl.dev/) | Analysing JavaScript-rendered pages; comparing raw vs. rendered content | `export FIRECRAWL_API_KEY=fc-…` |
| [DataForSEO](https://dataforseo.com/) (paid per request) | `/seo serp`, `/seo backlinks`, `--dataforseo` on-page data | `export DATAFORSEO_LOGIN=… DATAFORSEO_PASSWORD=…` |
| openpyxl + reportlab | Excel and PDF exports | `pip install openpyxl reportlab` or `./install.sh --with-reports` |

Details: [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md). Claude always tells you before calling a paid API.

## Limits (read this)

- Scores are a **heuristic summary** of automated checks — not a Google metric and not a ranking prediction.
- Speed checks are a single server-response measurement from your machine. For real Core Web Vitals use PageSpeed Insights / Search Console.
- Without Firecrawl, pages are analysed as raw HTML (what most crawlers and AI fetchers see first). Google does render JavaScript.
- Structured-data validation is a fast first pass; confirm with Google's [Rich Results Test](https://search.google.com/test/rich-results).
- The crawler stays on the start URL's host, respects your `--max-pages`, and doesn't log in or submit forms.
- It identifies itself as `OpenSEOAudit`; some sites' bot protection may block it. Then Claude can analyse HTML you provide (`--html-file`).

## Development

```bash
python3 -m pytest              # 60+ tests against a bundled demo site with planted problems (no network needed)
python3 tests/fixture_server.py 8765   # browse the demo site at http://127.0.0.1:8765/
python3 tools/generate_docs.py # regenerate docs/CHECKS.md and examples/
claude plugin validate .       # validate the plugin manifests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to add a check. MIT licensed — see [LICENSE](LICENSE).
