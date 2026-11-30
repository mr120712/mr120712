# How scores and priorities work

Scores make the report easy to read and to track over time. They are **not** a Google metric and don't predict rankings.

## Severity

| Severity | Penalty | Used for |
|---|---:|---|
| critical | 30 | Can remove the page/site from search entirely (noindex, error status, robots.txt blocking, robots.txt 5xx) |
| high | 15 | Seriously limits visibility, rich-result eligibility or AI visibility |
| medium | 7 | Holding the page back |
| low | 3 | Polish / best practice |
| info | 0 | For information only — e.g. blocking AI *training* crawlers, optional llms.txt |

## Area scores

Each area that was checked starts at **100** and loses the penalty for each issue in it.
In a site audit the penalty is scaled by reach: `penalty × (0.5 + 0.5 × pages affected ÷ pages crawled)`,
so an issue on every page costs the full penalty and one on a single page costs about half.
Scores are floored at 0.

## Overall score

Weighted average of the areas that were checked:

| Area | Weight |
|---|---:|
| Technical SEO | 25 |
| Content quality | 20 |
| Crawlability (robots & sitemaps) | 10 |
| Structured data | 10 |
| Images | 10 |
| AI search readiness | 10 |
| Local SEO | 5 |
| E-commerce | 5 |
| International | 5 |

Areas that don't apply (e.g. Local SEO on a page with no local signals) aren't scored and don't drag the average.

**Critical cap:** if any critical issue exists, the overall score is capped at **69** (grade D), because one critical problem can make
everything else irrelevant.

Grades: **A** ≥ 90 · **B** ≥ 80 · **C** ≥ 70 · **D** ≥ 60 · **F** < 60.

## Priority

Findings are sorted by `impact ÷ effort`, where impact is the severity penalty (boosted when more pages are affected) and
effort is 1 (quick), 2 (moderate) or 3 (significant). Labels:

- **Fix now** — critical, or high and quick
- **Fix next** — other high and medium
- **Nice to have** — low
- **FYI** — info

## Evidence strength

Every check cites a source and says how strong it is: *Google documentation*, *Official crawler documentation*, *Web standard*,
*Measured best practice* or *Heuristic*. Thresholds like title length, word counts or readability scores are heuristics and are
labelled as such. See [CHECKS.md](CHECKS.md).
