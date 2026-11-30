"""Whole-site audit: crawl internal links breadth-first, analyse each page, then look for site-wide patterns."""

from __future__ import annotations

import re
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit, urlunsplit

from .analyze import build_report, page_summary, run_modules
from .checks import crawlability
from .context import Fetcher, Options, build_context
from .findings import Collector, Finding

SKIP_EXT = re.compile(r"\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|json|xml|txt|zip|gz|rar|7z|mp3|mp4|mov|avi|webm|wav|woff2?|ttf|eot|docx?|xlsx?|pptx?|csv|exe|dmg)$", re.I)
AUDIT_MODULES = ["technical", "content", "schema", "images", "geo", "local:auto", "ecommerce:auto", "international:auto"]


def canonical_key(url: str) -> str:
    parts = urlsplit(url)
    path = parts.path or "/"
    return urlunsplit((parts.scheme, parts.netloc.lower(), path, parts.query, ""))


def _in_scope(url: str, root: str) -> bool:
    a, b = urlsplit(url), urlsplit(root)
    return a.netloc.lower() == b.netloc.lower() and a.scheme in ("http", "https") and not SKIP_EXT.search(a.path)


def audit(start_url: str, max_pages: int = 30, options: Options | None = None, workers: int = 6, progress: bool = True) -> dict:
    options = options or Options()
    # keep per-page network checks modest during a crawl
    options.max_resource_checks = min(options.max_resource_checks, 8)
    fetcher = Fetcher(options)
    first = build_context(start_url, fetcher)
    root = first.final_url
    site = Collector(root)
    extras: dict = {}

    # site-level crawlability first: robots + sitemaps
    extras.update(crawlability.check_robots(fetcher, root, site))
    extras.update(crawlability.check_sitemaps(fetcher, root, site, sample=15))
    sitemap_urls = [u for u in extras.pop("sitemap_urls", []) if _in_scope(u, root)]

    contexts = {canonical_key(root): (first, 0)}
    depth_of = {canonical_key(root): 0}
    frontier = [l.url for l in first.page.links if l.internal and _in_scope(l.url, root) and not l.nofollow]
    for u in frontier:
        depth_of.setdefault(canonical_key(u), 1)
    # seed with sitemap URLs too, so orphaned-but-listed pages are seen
    queue = list(dict.fromkeys(frontier + sitemap_urls))
    seen = set(contexts)
    redirected_to: dict[str, tuple[int, str]] = {}

    def load(u):
        return u, build_context(u, fetcher)

    while queue and len(contexts) < max_pages:
        batch = []
        while queue and len(batch) < workers and len(contexts) + len(batch) < max_pages:
            u = queue.pop(0)
            k = canonical_key(u)
            if k in seen:
                continue
            seen.add(k)
            batch.append(u)
        if not batch:
            break
        with ThreadPoolExecutor(max_workers=workers) as pool:
            for u, ctx in pool.map(load, batch):
                k = canonical_key(u)
                d = depth_of.get(k, 9)
                fk = canonical_key(ctx.final_url)
                if fk != k and fk in contexts:
                    redirected_to[k] = (ctx.response.status, ctx.final_url)  # already crawled under its final URL
                    continue
                contexts[k] = (ctx, d)
                if progress:
                    print(f"  [{len(contexts)}/{max_pages}] {ctx.response.status or 'ERR'} {u}", file=sys.stderr)
                seen.add(fk)
                if ctx.response.ok and ctx.page and _in_scope(ctx.final_url, root):
                    for l in ctx.page.links:
                        if l.internal and not l.nofollow and _in_scope(l.url, root):
                            lk = canonical_key(l.url)
                            depth_of.setdefault(lk, d + 1)
                            if lk not in seen:
                                queue.append(l.url)

    # per-page analysis (sequential: modules may fetch sub-resources through the shared cache)
    page_findings: list[Finding] = []
    pages = []
    status_by_url: dict[str, tuple[int, str]] = dict(redirected_to)
    analysed_finals: set[str] = set()
    for k, (ctx, d) in list(contexts.items()):
        status_by_url[k] = (ctx.response.status, ctx.final_url)
        fk = canonical_key(ctx.final_url)
        if fk in analysed_finals:
            del contexts[k]  # two crawled URLs ended on the same page (redirect); analyse it once
            continue
        analysed_finals.add(fk)
        c = Collector(ctx.final_url)
        page_extras: dict = {}
        is_root = k == canonical_key(root)
        canon = ctx.page.canonicals[0] if ctx.page.canonicals else None
        duplicate = bool(canon) and canonical_key(canon).rstrip("/") != canonical_key(ctx.final_url).rstrip("/")
        # Non-indexable and canonicalised-away pages won't rank on their own: only check the technical basics.
        modules = AUDIT_MODULES if is_root or (ctx.indexable and not duplicate) else ["technical"]
        run_modules(ctx, c, modules, page_extras)
        if not is_root:
            for f in list(c.findings):
                if f.id == "TECH-STATUS" and 400 <= ctx.response.status < 500:
                    c.findings.remove(f)  # reported via SITE-BROKEN-LINKS / SITEMAP-BAD-URLS instead
                elif f.id == "TECH-NOINDEX":
                    f.severity = "medium"
                    f.detail += " Make sure that's intentional — if it is, this can be ignored."
                elif f.id in ("TECH-NOFOLLOW-PAGE", "TECH-CANONICAL-OTHER") and duplicate is False and not ctx.indexable:
                    c.findings.remove(f)
        summary = page_summary(ctx)
        summary["depth"] = d
        summary["findings"] = len(c.findings)
        summary["schema_types"] = page_extras.get("schema_types", [])
        pages.append(summary)
        page_findings.extend(c.findings)
        site.categories |= c.categories
        if k == canonical_key(root):
            for key in ("ai_crawlers", "llms_txt", "schema_drafts", "page_kind"):
                if key in page_extras:
                    extras[key] = page_extras[key]

    # merge identical per-page findings into one finding with a list of affected URLs
    merged: dict[str, Finding] = {}
    for f in page_findings:
        if f.id in ("GEO-LLMS-TXT", "GEO-TRAINING-BOTS", "GEO-SEARCH-BOT-BLOCKED") and f.id in merged:
            continue  # site-wide by nature; report once
        if f.id not in merged:
            merged[f.id] = Finding(**{**f.to_dict(), "urls": list(f.urls), "evidence": [f"{f.urls[0]}: {e}" for e in f.evidence[:3]]})
            merged[f.id].detail = f.detail
        else:
            m = merged[f.id]
            m.urls.extend(u for u in f.urls if u not in m.urls)
            if len(m.evidence) < 15:
                m.evidence.extend(f"{f.urls[0]}: {e}" for e in f.evidence[:2])
            if _sev_rank(f.severity) < _sev_rank(m.severity):
                m.severity = f.severity
    for m in merged.values():
        if len(m.urls) > 1:
            m.detail = f"Affects {len(m.urls)} of {len(pages)} crawled pages. Example: {m.detail}"
            m.verify = m.verify.replace(m.urls[0], "<url>")
    site.findings.extend(merged.values())

    _site_patterns(site, pages, contexts, status_by_url, sitemap_urls)
    total = len(pages)
    report = build_report("audit", start_url, pages, site, extras, notes=first.notes, total_pages=total)
    report["crawl"] = {
        "pages_crawled": total,
        "max_pages": max_pages,
        "sitemap_urls": extras.get("sitemap_url_count", 0),
        "stopped_early": bool(queue) and total >= max_pages,
    }
    return report


def _sev_rank(s: str) -> int:
    return ["critical", "high", "medium", "low", "info"].index(s)


def _site_patterns(site: Collector, pages, contexts, status_by_url, sitemap_urls) -> None:
    ok_pages = [p for p in pages if p["status"] == 200 and p["indexable"]]

    for field, cid in (("title", "SITE-DUP-TITLE"), ("meta_description", "SITE-DUP-DESC")):
        groups = defaultdict(list)
        for p in ok_pages:
            if p.get(field):
                groups[p[field].strip().lower()].append(p["final_url"])
        dups = {k: v for k, v in groups.items() if len(v) > 1}
        if dups:
            urls = [u for v in dups.values() for u in v]
            ev = [f"“{k[:70]}” × {len(v)}: {', '.join(v[:3])}" for k, v in list(dups.items())[:6]]
            site.add(cid, f"{len(dups)} {field.replace('_', ' ')}(s) are shared by multiple pages.", ev, urls=urls)
        else:
            site.ok(cid, "All unique")

    # links into broken / redirected pages
    broken, redirected = defaultdict(list), defaultdict(list)
    for k, (ctx, _) in contexts.items():
        if not ctx.response.ok:
            continue
        for l in ctx.page.links:
            if not l.internal:
                continue
            st = status_by_url.get(canonical_key(l.url))
            if not st:
                continue
            status, final = st
            if status == 0 or status >= 400:
                broken[l.url].append(ctx.final_url)
            elif canonical_key(final) != canonical_key(l.url) and status < 400:
                redirected[l.url].append(ctx.final_url)
    if broken:
        ev = [f"{u} (HTTP {status_by_url[canonical_key(u)][0] or 'error'}) ← linked from {len(src)} page(s), e.g. {src[0]}" for u, src in list(broken.items())[:10]]
        site.add("SITE-BROKEN-LINKS", f"{len(broken)} broken internal URL(s) are linked.", ev, urls=list({s for v in broken.values() for s in v}))
    else:
        site.ok("SITE-BROKEN-LINKS", "No broken internal links among crawled pages")
    if redirected:
        ev = [f"{u} → {status_by_url[canonical_key(u)][1]} ← from {src[0]}" for u, src in list(redirected.items())[:10]]
        site.add("SITE-REDIRECT-LINKS", f"{len(redirected)} internal link target(s) redirect.", ev, urls=list({s for v in redirected.values() for s in v}))

    deep = [p for p in ok_pages if p.get("depth", 0) >= 4 and p.get("depth", 0) < 9]
    if deep:
        site.add("SITE-DEEP-PAGES", f"{len(deep)} page(s) are 4+ clicks from the start page.", [f"depth {p['depth']}: {p['final_url']}" for p in deep[:10]], urls=[p["final_url"] for p in deep])

    if sitemap_urls:
        listed = {canonical_key(u).rstrip("/") for u in sitemap_urls}
        missing = [p["final_url"] for p in ok_pages if canonical_key(p["final_url"]).rstrip("/") not in listed and (p.get("canonical") or p["final_url"]).rstrip("/") == p["final_url"].rstrip("/")]
        if missing:
            site.add("SITE-NOT-IN-SITEMAP", f"{len(missing)} crawled indexable page(s) aren't in the sitemap.", missing[:10], urls=missing)

    thin = [p for p in ok_pages if p["word_count"] < 150]
    if len(ok_pages) >= 5 and len(thin) / len(ok_pages) > 0.3:
        site.add("SITE-THIN-PAGES", f"{len(thin)} of {len(ok_pages)} indexable pages have under 150 words.", [f"{p['word_count']} words: {p['final_url']}" for p in thin[:10]], urls=[p["final_url"] for p in thin])
