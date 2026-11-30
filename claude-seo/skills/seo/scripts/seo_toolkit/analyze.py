"""Run a set of check modules against one page and build a report dict."""

from __future__ import annotations

from datetime import datetime, timezone

from . import __version__
from .checks import content, crawlability, ecommerce, geo, images, international, local, schema, technical
from .context import Fetcher, Options, build_context
from .findings import Collector, prioritise, score

# Which modules each command runs. "auto" modules only score when the page shows relevant signals.
COMMANDS: dict[str, list[str]] = {
    "page": ["technical", "content", "schema", "images", "geo", "local:auto", "ecommerce:auto", "international:auto"],
    "technical": ["technical", "robots", "international:auto"],
    "content": ["content"],
    "schema": ["schema"],
    "images": ["images"],
    "geo": ["geo", "schema:quiet"],
    "local": ["local:force", "schema:quiet"],
    "ecommerce": ["ecommerce:force", "schema:quiet"],
    "international": ["international:force"],
}


def analyze_page(url: str, command: str = "page", fetcher: Fetcher | None = None, options: Options | None = None) -> dict:
    fetcher = fetcher or Fetcher(options or Options())
    ctx = build_context(url, fetcher)
    c = Collector(ctx.final_url)
    extras: dict = {}
    run_modules(ctx, c, COMMANDS[command], extras)
    return build_report(command, url, [page_summary(ctx)], c, extras, notes=ctx.notes)


def run_modules(ctx, c: Collector, modules: list[str], extras: dict) -> None:
    for spec in modules:
        name, _, mode = spec.partition(":")
        if ctx.response.error or (ctx.response.status >= 400 and name != "technical"):
            if name != "technical":
                continue
        if name == "technical":
            technical.run(ctx, c)
        elif name == "robots":
            if ctx.options.html_override is None:
                extras.update(crawlability.check_robots(ctx.fetcher, ctx.final_url, c))
        elif name == "content":
            content.run(ctx, c)
        elif name == "schema":
            if mode == "quiet":
                # used for context only (e.g. drafts for geo/local) — don't score schema here
                tmp = Collector(c.url)
                extras.update(schema.run(ctx, tmp))
            else:
                extras.update(schema.run(ctx, c))
        elif name == "images":
            extras.update(images.run(ctx, c))
        elif name == "geo":
            extras.update(geo.run(ctx, c))
        elif name == "local":
            extras.update(local.run(ctx, c, force=mode == "force"))
        elif name == "ecommerce":
            extras.update(ecommerce.run(ctx, c, force=mode == "force"))
        elif name == "international":
            extras.update(international.run(ctx, c, force=mode == "force"))


def page_summary(ctx) -> dict:
    r, p = ctx.response, ctx.rendered or ctx.page
    return {
        "url": ctx.url,
        "final_url": r.final_url,
        "status": r.status,
        "error": r.error,
        "redirects": [{"url": u, "status": s} for u, s in r.redirects],
        "ttfb_ms": r.ttfb_ms,
        "elapsed_ms": r.elapsed_ms,
        "html_kb": round(ctx.page.html_bytes / 1024, 1),
        "title": p.title,
        "meta_description": p.meta_first("description"),
        "h1": p.h1s[:3],
        "canonical": ctx.page.canonicals[0] if ctx.page.canonicals else None,
        "lang": p.lang,
        "indexable": ctx.indexable,
        "word_count": p.word_count,
        "raw_word_count": ctx.page.word_count,
        "internal_links": len({l.url for l in p.links if l.internal}),
        "external_links": len({l.url for l in p.links if not l.internal}),
        "images": len(p.images),
        "fetcher": r.fetcher,
    }


def build_report(command: str, target: str, pages: list[dict], c: Collector, extras: dict, notes: list[str] | None = None, total_pages: int = 1) -> dict:
    findings = prioritise(c.findings, total_pages)
    scores = score(findings, c.categories, total_pages)
    return {
        "tool": "open-seo",
        "version": __version__,
        "command": command,
        "target": target,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "score": scores,
        "pages": pages,
        "findings": [f.to_dict() for f in findings],
        "passed": [vars(p) for p in c.passed],
        "extras": extras,
        "notes": notes or [],
    }
