"""Render a report dict as plain-English Markdown."""

from __future__ import annotations

import json

from .catalog import CATEGORY_LABELS

SEV_ICON = {"critical": "🔴 Critical", "high": "🟠 High", "medium": "🟡 Medium", "low": "🔵 Low", "info": "⚪ Info"}
GRADE_TEXT = {
    "A": "Excellent — only polish left.",
    "B": "Good — a few improvements will make a real difference.",
    "C": "Fair — some issues are holding this back.",
    "D": "Needs work — important problems found.",
    "F": "Poor — serious problems are likely hurting visibility.",
}
COMMAND_TITLE = {
    "audit": "Site audit", "page": "Page audit", "technical": "Technical SEO check", "content": "Content quality check",
    "schema": "Structured data check", "images": "Image optimisation check", "geo": "AI search readiness check",
    "local": "Local SEO check", "ecommerce": "E-commerce SEO check", "international": "International SEO check",
    "sitemap": "Sitemap & robots.txt check",
}


def bar(score: int, width: int = 20) -> str:
    filled = round(score / 100 * width)
    return "█" * filled + "░" * (width - filled)


def _finding_block(i: int, f: dict, multi: bool) -> list[str]:
    out = [f"### {i}. {f['title']}", ""]
    out.append(f"{SEV_ICON[f['severity']]} · **{f['priority']}** · effort: {f['effort']} · `{f['id']}`")
    out.append("")
    out.append(f"**What we found:** {f['detail']}")
    if multi and len(f["urls"]) > 1:
        shown = ", ".join(f["urls"][:5]) + (f" … (+{len(f['urls']) - 5} more)" if len(f["urls"]) > 5 else "")
        out.append(f"**Pages affected ({len(f['urls'])}):** {shown}")
    if f["evidence"]:
        out.append("")
        out.append("**Evidence:**")
        for e in f["evidence"][:8]:
            out.append(f"- `{e}`" if len(e) < 160 and "`" not in e else f"- {e}")
        if len(f["evidence"]) > 8:
            out.append(f"- … and {len(f['evidence']) - 8} more (see the JSON report)")
    out.append("")
    out.append(f"**Why it matters:** {f['why']}")
    out.append(f"*Evidence strength: {f['basis']} — [source]({f['source']})*")
    out.append("")
    out.append(f"**How to fix:** {f['fix']}")
    out.append("")
    out.append(f"**How to check it worked:** {f['verify']}")
    out.append("")
    return out


def to_markdown(report: dict, top: int = 5) -> str:
    s = report["score"]
    multi = report["command"] == "audit"
    title = COMMAND_TITLE.get(report["command"], report["command"])
    out = [f"# {title}: {report['target']}", ""]
    meta = f"Generated {report['generated_at']} · open-seo v{report['version']}"
    if multi:
        crawl = report.get("crawl", {})
        meta += f" · {crawl.get('pages_crawled', len(report['pages']))} pages crawled"
        if crawl.get("stopped_early"):
            meta += f" (stopped at the {crawl['max_pages']}-page limit; use --max-pages to crawl more)"
    out += [f"*{meta}*", ""]

    if s["categories"]:
        out.append(f"## Score: {s['overall']}/100 (grade {s['grade']})")
        out.append("")
        out.append(f"`{bar(s['overall'])}` {GRADE_TEXT[s['grade']]}")
        if s["capped_by_critical"]:
            out.append("")
            out.append("> The score is capped at 69 because at least one **critical** issue can stop pages appearing in search at all. Fix those first.")
        out.append("")
        out.append("| Area | Score | Grade | Issues |")
        out.append("|---|---:|:---:|---:|")
        for cat, v in s["categories"].items():
            n = sum(1 for f in report["findings"] if f["category"] == cat and f["severity"] != "info")
            out.append(f"| {v['label']} | {v['score']} | {v['grade']} | {n} |")
        out.append("")
        c = s["counts"]
        out.append(f"Issues: {c['critical']} critical · {c['high']} high · {c['medium']} medium · {c['low']} low · {c['info']} informational")
        out.append("")

    actionable = [f for f in report["findings"] if f["severity"] != "info"]
    if actionable:
        out.append(f"## Fix these first ({min(top, len(actionable))} of {len(actionable)})")
        out.append("")
        out.append("Ordered by impact ÷ effort: the biggest wins for the least work come first.")
        out.append("")
        for i, f in enumerate(actionable[:top], 1):
            out += _finding_block(i, f, multi)
        rest = actionable[top:]
        if rest:
            out.append("## Everything else")
            out.append("")
            out.append("| # | Priority | Severity | Issue | Pages | Effort | ID |")
            out.append("|---:|---|---|---|---:|---|---|")
            for i, f in enumerate(rest, top + 1):
                out.append(f"| {i} | {f['priority']} | {SEV_ICON[f['severity']]} | {f['title']} — {f['detail']} | {len(f['urls'])} | {f['effort']} | `{f['id']}` |")
            out.append("")
            out.append("Ask for details on any of these, e.g. *\"explain " + rest[0]["id"] + "\"*. Full evidence, fixes and re-tests are in the JSON report.")
            out.append("")
    else:
        out += ["## No issues found", "", "Nothing to fix in the areas checked. 🎉", ""]

    infos = [f for f in report["findings"] if f["severity"] == "info"]
    if infos:
        out.append("## For your information")
        out.append("")
        for f in infos:
            out.append(f"- **{f['title']}** — {f['detail']} {f['why']} ([source]({f['source']}))")
        out.append("")

    if report["passed"]:
        out.append("## What's already working")
        out.append("")
        seen = set()
        for p in report["passed"]:
            if p["id"] in seen:
                continue
            seen.add(p["id"])
            label = CATEGORY_LABELS.get(p["category"], p["category"])
            out.append(f"- ✅ {label}: {p['evidence'] or p['id']}")
        out.append("")

    out += _extras(report)

    if not multi and report["pages"]:
        p = report["pages"][0]
        out.append("## Page facts")
        out.append("")
        rows = [
            ("URL", p["final_url"]),
            ("HTTP status", f"{p['status']}" + (f" after {len(p['redirects'])} redirect(s)" if p["redirects"] else "")),
            ("Response time", f"{p['ttfb_ms']} ms to first byte, {p['elapsed_ms']} ms total" if p.get("fetcher") == "urllib" else "n/a"),
            ("Title", p["title"] or "—"),
            ("Meta description", p["meta_description"] or "—"),
            ("H1", " / ".join(p["h1"]) or "—"),
            ("Canonical", p["canonical"] or "—"),
            ("Language", p["lang"] or "—"),
            ("Indexable", "yes" if p["indexable"] else "no"),
            ("Words", f"{p['word_count']}" + (f" (raw HTML: {p['raw_word_count']})" if p["raw_word_count"] != p["word_count"] else "")),
            ("Links", f"{p['internal_links']} internal, {p['external_links']} external"),
            ("Images", str(p["images"])),
            ("HTML size", f"{p['html_kb']} KB"),
        ]
        out.append("| | |")
        out.append("|---|---|")
        for k, v in rows:
            out.append(f"| {k} | {str(v).replace('|', '¦')} |")
        out.append("")
    elif multi and report["pages"]:
        out.append("## Pages crawled")
        out.append("")
        out.append("| Status | Depth | Words | Issues | URL |")
        out.append("|---:|---:|---:|---:|---|")
        for p in sorted(report["pages"], key=lambda x: (-x.get("findings", 0), x["final_url"]))[:60]:
            out.append(f"| {p['status'] or 'ERR'} | {p.get('depth', '')} | {p['word_count']} | {p.get('findings', '')} | {p['final_url']} |")
        if len(report["pages"]) > 60:
            out.append(f"| | | | | … {len(report['pages']) - 60} more in the JSON report |")
        out.append("")

    if report.get("notes"):
        out.append("## Notes")
        out.append("")
        out += [f"- {n}" for n in report["notes"]]
        out.append("")
    out.append("---")
    out.append("*Automated checks are a starting point. Scores are a heuristic summary, not a Google metric. "
               "Confirm structured data with Google's Rich Results Test and real-world speed with PageSpeed Insights / Search Console.*")
    return "\n".join(out) + "\n"


def _extras(report: dict) -> list[str]:
    ex = report.get("extras", {})
    out: list[str] = []
    if ex.get("ai_crawlers"):
        out += ["## AI crawler access", "", "| Crawler | Owner | Purpose | Access | Rule |", "|---|---|---|---|---|"]
        for r in ex["ai_crawlers"]:
            out.append(f"| {r['agent']} | {r['owner']} | {r['purpose']} | {'✅ allowed' if r['allowed'] else '⛔ blocked'} | {r['rule']} |")
        out.append("")
        out.append("*search* = shows/cites pages in AI answers · *user-fetch* = fetches a page when a user asks · *training* = collects data for model training (blocking is a policy choice).")
        out.append("")
    if ex.get("sitemaps"):
        out += ["## Sitemaps", ""]
        for sm in ex["sitemaps"]:
            if sm["type"] == "index":
                out.append(f"- {sm['url']} — sitemap index with {sm['children']} sitemap(s)")
            else:
                out.append(f"- {sm['url']} — {sm['urls']} URLs ({sm['bytes'] / 1024:.0f} KB)")
        if ex.get("sitemap_sampled"):
            out.append(f"- Sampled {ex['sitemap_sampled']} of {ex.get('sitemap_url_count')} URLs for status, indexability and canonical.")
        out.append("")
    if ex.get("hreflang"):
        out += ["## hreflang set", ""] + [f"- `{h['lang']}` → {h['url']}" for h in ex["hreflang"]] + [""]
    drafts = [d for d in ex.get("schema_drafts", []) if d]
    if drafts:
        out += ["## Suggested structured data (draft)", "",
                "Starting points generated from what's on the page. Replace every `<…>` placeholder with real, visible information before publishing, then test it.", ""]
        for d in drafts:
            out += [f"**{d['@type']}**", "", "```html", '<script type="application/ld+json">', json.dumps(d, indent=2, ensure_ascii=False), "</script>", "```", ""]
    if ex.get("schema_types"):
        out += [f"Structured data types found: {', '.join(ex['schema_types'])}", ""]
    for key, label in (("serp", "Google results (DataForSEO)"), ("backlinks", "Backlink summary (DataForSEO)"), ("onpage", "DataForSEO On-Page summary")):
        if ex.get(key):
            out += [f"## {label}", "", "```json", json.dumps(ex[key], indent=2, ensure_ascii=False)[:4000], "```", ""]
    return out
