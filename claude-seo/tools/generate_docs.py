#!/usr/bin/env python3
"""Regenerate docs/CHECKS.md and the sample reports in examples/ from the bundled demo site.

    python3 tools/generate_docs.py            # both
    python3 tools/generate_docs.py --checks   # only docs/CHECKS.md
"""

from __future__ import annotations

import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "skills", "seo", "scripts"))
sys.path.insert(0, os.path.join(ROOT, "tests"))
os.environ["NO_PROXY"] = os.environ["no_proxy"] = "127.0.0.1,localhost"

from seo_toolkit.catalog import CATEGORY_LABELS, CHECKS  # noqa: E402

DEMO_PORT = 8765


def checks_markdown() -> str:
    out = [
        "# Every check",
        "",
        "Generated from `skills/seo/scripts/seo_toolkit/catalog.py` by `tools/generate_docs.py` — don't edit by hand.",
        "",
        "**Evidence strength** tells you how solid the reason behind each check is:",
        "",
        "- **Google documentation** — stated in Google Search Central.",
        "- **Official crawler documentation** — published by the company running the crawler.",
        "- **Web standard** — HTML/HTTP/sitemaps.org/schema.org/RFC specifications.",
        "- **Measured best practice** — web.dev / Core Web Vitals guidance backed by field data.",
        "- **Heuristic** — a widely used rule of thumb. Useful, but not a documented ranking rule.",
        "",
        f"{len(CHECKS)} checks in {len(CATEGORY_LABELS)} areas.",
        "",
    ]
    for cat, label in CATEGORY_LABELS.items():
        rows = [(cid, m) for cid, m in CHECKS.items() if m["cat"] == cat]
        if not rows:
            continue
        out += [f"## {label}", "", "| ID | Check | Default severity | Effort | Evidence |", "|---|---|---|---|---|"]
        for cid, m in rows:
            out.append(f"| `{cid}` | **{m['title']}** — {m['why']} | {m['sev']} | {m['effort']} | [{m['basis']}]({m['source']}) |")
        out.append("")
    return "\n".join(out) + "\n"


def write(path: str, text: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)
    print("wrote", os.path.relpath(path, ROOT))


def scrub(obj):
    """Make sample reports stable: fixed timestamps and timings."""
    text = json.dumps(obj, ensure_ascii=False)
    text = re.sub(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", "2026-01-15T10:00:00Z", text)
    obj = json.loads(text)
    for p in obj.get("pages", []):
        p["ttfb_ms"], p["elapsed_ms"] = 42, 58
    for p in obj.get("passed", []):
        if p["id"] == "TECH-SLOW-TTFB":
            p["evidence"] = "TTFB 42 ms"
    return obj


def examples() -> None:
    import fixture_server
    from seo_toolkit import export, verify
    from seo_toolkit.analyze import analyze_page
    from seo_toolkit.cli import run_sitemap
    from seo_toolkit.context import Options
    from seo_toolkit.crawl import audit
    from seo_toolkit.report import to_markdown

    server, base = fixture_server.start(DEMO_PORT)
    ex = os.path.join(ROOT, "examples")
    try:
        runs = {
            "page": analyze_page(base + "/", "page"),
            "technical": analyze_page(base + "/", "technical"),
            "content": analyze_page(base + "/blog/sourdough-guide", "content"),
            "schema": analyze_page(base + "/blog/sourdough-guide", "schema"),
            "geo": analyze_page(base + "/", "geo"),
            "ecommerce": analyze_page(base + "/products/sourdough-loaf", "ecommerce"),
            "sitemap": run_sitemap(base + "/", Options()),
            "audit": audit(base + "/", max_pages=30, progress=False),
        }
        for name, rep in runs.items():
            rep = scrub(rep)
            write(os.path.join(ex, f"{name}-report.md"), to_markdown(rep, top=5))
            if name == "audit":
                write(os.path.join(ex, "audit-report.json"), json.dumps(rep, indent=2, ensure_ascii=False))
                for fmt in ("html", "csv", "xlsx", "pdf"):
                    try:
                        export.export(rep, fmt, os.path.join(ex, f"audit-report.{fmt}"))
                        print("wrote", f"examples/audit-report.{fmt}")
                    except export.MissingDependency as exc:
                        print("skipped", fmt, exc)
        # a "before/after" verification: pretend the product offer and breadcrumb were fixed
        before = scrub(runs["ecommerce"])
        after = json.loads(json.dumps(before))
        after["findings"] = [f for f in after["findings"] if f["id"] not in ("ECOM-OFFER", "ECOM-BREADCRUMB")]
        after["score"]["overall"], after["score"]["grade"] = 97, "A"
        after["score"]["categories"]["ecommerce"]["score"] = 97
        after["generated_at"] = "2026-01-16T09:30:00Z"
        write(os.path.join(ex, "verify-report.md"), verify.to_markdown(verify.compare(before, after)))
    finally:
        server.shutdown()


if __name__ == "__main__":
    write(os.path.join(ROOT, "docs", "CHECKS.md"), checks_markdown())
    if "--checks" not in sys.argv:
        examples()
