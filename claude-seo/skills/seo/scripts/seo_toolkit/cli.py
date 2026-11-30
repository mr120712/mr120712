"""Command-line entry point: `python3 seo.py <command> <url> [options]`."""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime
from urllib.parse import urlsplit

from . import __version__
from . import report as md
from .analyze import COMMANDS, analyze_page, build_report
from .context import Fetcher, Options
from .findings import Collector

PAGE_COMMANDS = list(COMMANDS)
HELP = {
    "audit": "Crawl a site (default 30 pages) and audit every area",
    "page": "Full audit of a single page",
    "technical": "Status, redirects, HTTPS, indexability, canonical, meta tags, speed signals, robots.txt",
    "content": "Headings, depth, readability, duplication, links, author/date signals",
    "schema": "Validate Schema.org structured data and draft missing markup",
    "images": "Alt text, dimensions, lazy loading, file size and format",
    "geo": "AI search readiness: AI crawler access, raw-HTML content, structure, entity markup",
    "local": "Local SEO: LocalBusiness markup, NAP, tap-to-call, maps",
    "ecommerce": "Product markup, offers, reviews, faceted URLs",
    "international": "hreflang codes, return links, x-default, language signals",
    "sitemap": "robots.txt and XML sitemap validation, with a sample of listed URLs",
}


def _slug(url: str) -> str:
    parts = urlsplit(url)
    base = (parts.hostname or "page") + (parts.path if parts.path not in ("", "/") else "")
    return re.sub(r"[^a-zA-Z0-9]+", "-", base).strip("-")[:80] or "page"


def save(rep: dict, out_dir: str) -> str:
    os.makedirs(out_dir, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    path = os.path.join(out_dir, f"{_slug(rep['target'])}-{rep['command']}-{stamp}.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(rep, fh, indent=2, ensure_ascii=False)
    return path


def _options(a) -> Options:
    html = None
    if getattr(a, "html_file", None):
        with open(a.html_file, encoding="utf-8", errors="replace") as fh:
            html = fh.read()
    return Options(
        check_resources=not a.no_network_checks,
        max_resource_checks=a.max_resource_checks,
        fetcher=a.fetcher,
        html_override=html,
    )


def run_sitemap(url: str, opts: Options) -> dict:
    from .checks import crawlability

    fetcher = Fetcher(opts)
    c = Collector(url)
    extras = {}
    extras.update(crawlability.check_robots(fetcher, url, c))
    extras.update(crawlability.check_sitemaps(fetcher, url, c, sample=opts.max_resource_checks))
    extras.pop("sitemap_urls", None)
    return build_report("sitemap", url, [], c, extras)


def run_command(command: str, url: str, a) -> dict:
    from .http import normalize_input_url

    url = normalize_input_url(url) if not a.html_file else url
    opts = _options(a)
    if command == "audit":
        from .crawl import audit

        return audit(url, max_pages=a.max_pages, options=opts, progress=not a.quiet)
    if command == "sitemap":
        return run_sitemap(url, opts)
    rep = analyze_page(url, command, options=opts)
    if getattr(a, "dataforseo", False):
        from .integrations import dataforseo

        try:
            rep["extras"]["onpage"] = dataforseo.onpage(url, enable_javascript=a.fetcher == "firecrawl")
        except dataforseo.DataForSEOError as exc:
            rep["notes"].append(f"DataForSEO On-Page skipped: {exc}")
    return rep


def emit(rep: dict, a, saved: str | None) -> None:
    if a.json:
        print(json.dumps(rep, indent=2, ensure_ascii=False))
    else:
        print(md.to_markdown(rep, top=a.top))
    if saved:
        print(f"\nJSON report saved to: {saved}", file=sys.stderr if a.json else sys.stdout)
    for fmt in a.export or []:
        from .export import MissingDependency, export

        base = os.path.splitext(saved)[0] if saved else os.path.join(a.out_dir, f"{_slug(rep['target'])}-{rep['command']}")
        try:
            path = export(rep, fmt, f"{base}.{ 'xlsx' if fmt == 'excel' else fmt}")
            print(f"{fmt.upper()} report saved to: {path}", file=sys.stderr if a.json else sys.stdout)
        except MissingDependency as exc:
            print(f"Could not export {fmt}: {exc}", file=sys.stderr)


def common(p: argparse.ArgumentParser) -> None:
    p.add_argument("--json", action="store_true", help="print the full JSON report instead of Markdown")
    p.add_argument("--top", type=int, default=5, help="how many prioritised fixes to explain in detail (default 5)")
    p.add_argument("--out-dir", default=os.environ.get("SEO_REPORT_DIR", "seo-reports"), help="where JSON reports are saved (default ./seo-reports)")
    p.add_argument("--no-save", action="store_true", help="don't save a JSON report")
    p.add_argument("--export", action="append", choices=["md", "html", "csv", "xlsx", "excel", "pdf"], help="also export to this format (repeatable)")
    p.add_argument("--fetcher", choices=["auto", "urllib", "firecrawl"], default=os.environ.get("SEO_FETCHER", "auto"),
                   help="auto = plain HTTP, plus Firecrawl rendering for JS-only pages if FIRECRAWL_API_KEY is set")
    p.add_argument("--no-network-checks", action="store_true", help="skip extra requests (image sizes, canonical/hreflang targets)")
    p.add_argument("--max-resource-checks", type=int, default=25, help="cap on extra requests per page (default 25)")
    p.add_argument("--html-file", help="analyse a local HTML file instead of fetching (URL is still used to resolve links)")
    p.add_argument("--fail-under", type=int, help="exit with status 2 if the overall score is below this (for CI)")
    p.add_argument("--quiet", action="store_true", help="no crawl progress on stderr")


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8")
            sys.stderr.reconfigure(encoding="utf-8")
        except Exception:
            pass
    parser = argparse.ArgumentParser(prog="seo", description="Open SEO toolkit — plain-English SEO checks with evidence and re-tests.")
    parser.add_argument("--version", action="version", version=f"open-seo {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    for name in ["audit"] + PAGE_COMMANDS + ["sitemap"]:
        aliases = {"international": ["intl", "hreflang"], "sitemap": ["robots"]}.get(name, [])
        sp = sub.add_parser(name, help=HELP[name], description=HELP[name], aliases=aliases)
        sp.add_argument("url")
        common(sp)
        if name == "audit":
            sp.add_argument("--max-pages", type=int, default=30, help="maximum pages to crawl (default 30)")
        if name in PAGE_COMMANDS:
            sp.add_argument("--dataforseo", action="store_true", help="add DataForSEO On-Page data (needs credentials; paid)")

    v = sub.add_parser("verify", help="Re-run an earlier report (or compare two) to see what got fixed")
    v.add_argument("before", help="earlier JSON report")
    v.add_argument("after", nargs="?", help="newer JSON report (omit to re-run the same check now)")
    common(v)
    v.add_argument("--max-pages", type=int, default=None)

    e = sub.add_parser("export", help="Convert a JSON report to md/html/csv/xlsx/pdf")
    e.add_argument("report")
    e.add_argument("--format", "-f", required=True, choices=["md", "html", "csv", "xlsx", "excel", "pdf"])
    e.add_argument("--output", "-o")

    s = sub.add_parser("serp", help="Live Google results for a keyword via DataForSEO (paid)")
    s.add_argument("keyword")
    s.add_argument("--location", type=int, default=2840, help="DataForSEO location_code (2840 = United States, 2826 = UK, 2380 = Italy)")
    s.add_argument("--language", default="en")
    s.add_argument("--device", choices=["desktop", "mobile"], default="desktop")
    s.add_argument("--domain", help="highlight where this domain ranks")
    s.add_argument("--depth", type=int, default=10)

    b = sub.add_parser("backlinks", help="Backlink summary for a domain via DataForSEO (paid)")
    b.add_argument("target")

    sub.add_parser("doctor", help="Check Python, optional dependencies and API keys")
    sub.add_parser("checks", help="List every check with its evidence source")

    a = parser.parse_args(argv)
    a.command = {"intl": "international", "hreflang": "international", "robots": "sitemap"}.get(a.command, a.command)

    if a.command == "doctor":
        return doctor()
    if a.command == "checks":
        from .catalog import CHECKS

        for cid, m in CHECKS.items():
            print(f"{cid:28} {m['sev']:8} {m['cat']:13} {m['title']}  [{m['basis']}] {m['source']}")
        return 0
    if a.command == "export":
        from .export import MissingDependency, export

        with open(a.report, encoding="utf-8") as fh:
            rep = json.load(fh)
        ext = "xlsx" if a.format == "excel" else a.format
        out = a.output or os.path.splitext(a.report)[0] + "." + ext
        try:
            print(f"Saved: {export(rep, a.format, out)}")
        except MissingDependency as exc:
            print(str(exc), file=sys.stderr)
            return 1
        return 0
    if a.command in ("serp", "backlinks"):
        from .integrations import dataforseo

        try:
            data = dataforseo.serp(a.keyword, a.location, a.language, a.device, a.depth, a.domain) if a.command == "serp" else dataforseo.backlinks(a.target)
        except dataforseo.DataForSEOError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        print(json.dumps(data, indent=2, ensure_ascii=False))
        return 0
    if a.command == "verify":
        from . import verify

        with open(a.before, encoding="utf-8") as fh:
            before = json.load(fh)
        if a.after:
            with open(a.after, encoding="utf-8") as fh:
                after = json.load(fh)
        else:
            if before["command"] == "audit" and a.max_pages is None:
                a.max_pages = before.get("crawl", {}).get("max_pages", 30)
            after = run_command(before["command"], before["target"], a)
            if not a.no_save:
                print(f"New JSON report saved to: {save(after, a.out_dir)}")
        diff = verify.compare(before, after)
        print(json.dumps(diff, indent=2, ensure_ascii=False) if a.json else verify.to_markdown(diff))
        return 0

    rep = run_command(a.command, a.url, a)
    saved = None if a.no_save else save(rep, a.out_dir)
    emit(rep, a, saved)
    if a.fail_under is not None and rep["score"]["overall"] < a.fail_under:
        print(f"Score {rep['score']['overall']} is below --fail-under {a.fail_under}", file=sys.stderr)
        return 2
    return 0


def doctor() -> int:
    from .integrations import dataforseo, firecrawl

    ok = sys.version_info >= (3, 9)
    print(f"Python {sys.version.split()[0]}: {'OK' if ok else 'needs 3.9+'}")
    for mod, why in (("openpyxl", "Excel export"), ("reportlab", "PDF export")):
        try:
            __import__(mod)
            print(f"{mod}: installed ({why} available)")
        except ImportError:
            print(f"{mod}: not installed — optional, for {why} (pip install {mod})")
    print(f"Firecrawl: {'configured' if firecrawl.available() else 'not configured (optional: set FIRECRAWL_API_KEY)'}")
    print(f"DataForSEO: {'configured' if dataforseo.available() else 'not configured (optional: set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD)'}")
    from .http import request

    r = request("https://www.google.com/robots.txt", timeout=10)
    print(f"Network: {'OK' if r.status == 200 else 'problem — ' + str(r.error or r.status)}")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
