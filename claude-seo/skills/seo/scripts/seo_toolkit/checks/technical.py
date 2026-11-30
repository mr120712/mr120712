"""Technical SEO checks for a single page."""

from __future__ import annotations

import re
from urllib.parse import urlsplit, urlunsplit

from ..context import PageContext
from ..findings import Collector

SOFT_404_RE = re.compile(
    r"\b(page not found|404 error|error 404|not be found|doesn['’]t exist|does not exist|no longer available)\b", re.I
)


def _fmt_ms(ms: int) -> str:
    return f"{ms / 1000:.2f} s" if ms >= 1000 else f"{ms} ms"


def run(ctx: PageContext, c: Collector) -> None:
    c.touch("technical")
    r, p = ctx.response, ctx.page

    # --- reachability ---------------------------------------------------
    if r.error:
        c.add("TECH-FETCH", f"The request failed: {r.error}.", [f"GET {ctx.url} → {r.error}"])
        return
    if r.status >= 400:
        c.add("TECH-STATUS", f"The page returned HTTP {r.status}.", [f"GET {r.final_url} → HTTP {r.status}"])
        return
    c.ok("TECH-STATUS", f"HTTP {r.status}")

    if r.redirects:
        chain = [f"{u} → {s}" for u, s in r.redirects] + [f"{r.final_url} → {r.status}"]
        if len(r.redirects) >= 2:
            c.add("TECH-REDIRECT-CHAIN", f"The URL redirects {len(r.redirects)} times before loading.", chain)
        temp = [(u, s) for u, s in r.redirects if s in (302, 307)]
        if temp:
            c.add("TECH-TEMP-REDIRECT", "A temporary redirect is used.", [f"{u} → {s}" for u, s in temp])
    else:
        c.ok("TECH-REDIRECT-CHAIN", "No redirects")

    # --- https -------------------------------------------------------------
    final = urlsplit(r.final_url)
    if final.scheme != "https":
        c.add("TECH-HTTPS", "The final URL uses http://.", [f"Final URL: {r.final_url}"])
    else:
        c.ok("TECH-HTTPS", "Served over HTTPS")
        if "strict-transport-security" not in r.headers:
            c.add("TECH-HSTS", "No Strict-Transport-Security header was sent.", ["Response headers lack strict-transport-security"])
        mixed = sorted({u for u in p.resources if u.startswith("http://")})
        if mixed:
            c.add("TECH-MIXED-CONTENT", f"{len(mixed)} resource(s) load over http://.", mixed[:10])
        if ctx.options.html_override is None and ctx.options.check_resources:
            http_url = urlunsplit(("http", final.netloc, final.path or "/", final.query, ""))
            hr = ctx.fetcher.get(http_url, follow=False)
            if not hr.error and hr.status == 200:
                c.add("TECH-HTTP-NOT-REDIRECTED", "The http:// version loads without redirecting.", [f"GET {http_url} → 200 (no redirect)"])
            elif not hr.error and hr.status in (301, 302, 307, 308):
                loc = hr.header("location") or ""
                if loc.startswith("https://"):
                    c.ok("TECH-HTTP-NOT-REDIRECTED", f"http:// → {hr.status} → https://")

    # --- indexability --------------------------------------------------------
    directives = ctx.robots_directives()
    sources = []
    if p.meta.get("robots"):
        sources.append(f'<meta name="robots" content="{"; ".join(p.meta["robots"])}">')
    if p.meta.get("googlebot"):
        sources.append(f'<meta name="googlebot" content="{"; ".join(p.meta["googlebot"])}">')
    if r.header("x-robots-tag"):
        sources.append(f"X-Robots-Tag: {r.header('x-robots-tag')}")
    if "noindex" in directives or "none" in directives:
        c.add("TECH-NOINDEX", "This page is excluded from search results by a noindex directive.", sources)
    else:
        c.ok("TECH-NOINDEX", "No noindex directive")
    if "nofollow" in directives or "none" in directives:
        c.add("TECH-NOFOLLOW-PAGE", "Links on this page won't be followed.", sources)

    robots, rstatus, _ = ctx.fetcher.robots(r.final_url) if ctx.options.html_override is None else (None, 0, None)
    if robots is not None:
        allowed, rule = robots.matching_rule(r.final_url, "Googlebot")
        if not allowed:
            c.add("TECH-ROBOTS-BLOCKED", "robots.txt disallows Googlebot from this URL.", [f"Matching rule: {rule}"])
        else:
            c.ok("TECH-ROBOTS-BLOCKED", "Allowed by robots.txt")

    # --- canonical -------------------------------------------------------------
    canon_raw = list(p.canonicals)
    header_canon = re.findall(r"<([^>]+)>\s*;\s*rel=\"?canonical\"?", r.header("link") or "")
    canonicals = list(dict.fromkeys(canon_raw + header_canon))
    if not canonicals:
        c.add("TECH-CANONICAL-MISSING", "No rel=canonical was found in the HTML or Link header.", ["No <link rel=\"canonical\"> in <head>"])
    elif len(set(canonicals)) > 1:
        c.add("TECH-CANONICAL-MULTIPLE", f"{len(set(canonicals))} different canonical URLs are declared.", canonicals)
    else:
        canonical = canonicals[0]
        if p.canonical_hrefs and not re.match(r"^https?://", p.canonical_hrefs[0], re.I):
            c.add("TECH-CANONICAL-RELATIVE", "The canonical href is relative.", [f"Resolved to {canonical}"])
        if _norm(canonical) != _norm(r.final_url):
            c.add(
                "TECH-CANONICAL-OTHER",
                "The canonical points somewhere else, so this URL is unlikely to rank itself.",
                [f"Page: {r.final_url}", f"Canonical: {canonical}"],
            )
            if ctx.options.check_resources and ctx.options.html_override is None:
                cr = ctx.fetcher.status_of(canonical)
                if cr.error or cr.status >= 300 or cr.redirects:
                    state = cr.error or (f"redirects to {cr.final_url}" if cr.redirects else f"HTTP {cr.status}")
                    c.add("TECH-CANONICAL-BROKEN", "The canonical target is not a live 200 URL.", [f"{canonical} → {state}"])
        else:
            c.ok("TECH-CANONICAL-OTHER", "Self-referencing canonical")

    # --- head basics --------------------------------------------------------
    title = (p.title or "").strip()
    if not title:
        c.add("TECH-TITLE-MISSING", "The page has no title (or it is empty).", ["<title> missing or empty"])
    else:
        n = len(title)
        if n < 15 or n > 65:
            c.add("TECH-TITLE-LENGTH", f"The title is {n} characters long.", [f'"{title}" ({n} chars)'])
        else:
            c.ok("TECH-TITLE-LENGTH", f'"{title}" ({n} chars)')
    if p.title_count > 1:
        c.add("TECH-TITLE-MULTIPLE", f"{p.title_count} <title> elements found.", [f"{p.title_count} × <title>"])

    desc = (p.meta_first("description") or "").strip()
    if not desc:
        c.add("TECH-META-DESC-MISSING", "No meta description was found.", ['No <meta name="description">'])
    else:
        n = len(desc)
        if n < 50 or n > 170:
            c.add("TECH-META-DESC-LENGTH", f"The meta description is {n} characters long.", [f'"{desc}" ({n} chars)'])
        else:
            c.ok("TECH-META-DESC-LENGTH", f"{n} chars")

    if not p.meta.get("viewport"):
        c.add("TECH-VIEWPORT", "No viewport meta tag was found.", ['No <meta name="viewport">'])
    else:
        c.ok("TECH-VIEWPORT", p.meta["viewport"][0])
    if not p.lang:
        c.add("TECH-LANG", "The <html> element has no lang attribute.", ["<html> without lang"])
    if not p.charset and "charset=" not in r.content_type:
        c.add("TECH-CHARSET", "No character encoding is declared.", ["No <meta charset> and no charset in Content-Type"])

    # --- performance signals (lab-free, rough) ----------------------------------
    if r.fetcher == "urllib":
        if r.ttfb_ms > 800:
            c.add(
                "TECH-SLOW-TTFB",
                f"The server took {_fmt_ms(r.ttfb_ms)} to start responding (measured once from this machine).",
                [f"Time to first byte: {_fmt_ms(r.ttfb_ms)}", f"Total download: {_fmt_ms(r.elapsed_ms)}"],
                severity="high" if r.ttfb_ms > 1800 else "medium",
            )
        else:
            c.ok("TECH-SLOW-TTFB", f"TTFB {_fmt_ms(r.ttfb_ms)}")
        if p.html_bytes > 1_000_000 or r.truncated:
            c.add("TECH-PAGE-WEIGHT", f"The HTML is {p.html_bytes / 1024:.0f} KB.", [f"HTML size: {p.html_bytes / 1024:.0f} KB"])
        if p.html_bytes > 2048 and not r.header("content-encoding"):
            c.add("TECH-COMPRESSION", "The HTML response was not compressed.", ["No Content-Encoding header on the HTML response"])

    blocking = [s.src for s in p.scripts if s.in_head and s.src and not s.async_ and not s.defer and (s.type in (None, "text/javascript", "application/javascript"))]
    if blocking:
        c.add("TECH-RENDER-BLOCKING", f"{len(blocking)} synchronous script(s) in <head>.", blocking[:8])

    # --- JS dependence ------------------------------------------------------------
    if ctx.rendered is not None and ctx.rendered is not p:
        raw_wc, rend_wc = p.word_count, ctx.rendered.word_count
        if rend_wc > max(150, raw_wc * 3):
            c.add(
                "TECH-JS-DEPENDENT",
                "Most of the content only appears after JavaScript runs.",
                [f"Words in raw HTML: {raw_wc}", f"Words after rendering (Firecrawl): {rend_wc}"],
            )
    else:
        from ..context import looks_js_shell

        if looks_js_shell(p) and r.ok:
            c.add(
                "TECH-JS-DEPENDENT",
                "The raw HTML has almost no text but loads JavaScript — the content is probably rendered client-side.",
                [f"Words in raw HTML: {p.word_count}", f"Scripts: {len(p.scripts)}"]
                + ([f"<noscript>: {p.noscript_text[:120]}"] if p.noscript_text else []),
                severity="high",
            )

    # --- soft 404 -----------------------------------------------------------------
    if r.status == 200 and (SOFT_404_RE.search(title) or any(SOFT_404_RE.search(h) for h in p.h1s)):
        c.add("TECH-SOFT-404", "The page says it wasn't found but returns 200 OK.", [f"Title: {title}"] + [f"H1: {h}" for h in p.h1s[:2]])

    # --- URL hygiene ----------------------------------------------------------------
    path = final.path
    problems = []
    if len(r.final_url) > 115:
        problems.append(f"{len(r.final_url)} characters long")
    if re.search(r"[A-Z]", path):
        problems.append("contains uppercase letters")
    if "_" in path:
        problems.append("uses underscores instead of hyphens")
    if final.query and final.query.count("&") >= 2:
        problems.append(f"{final.query.count('&') + 1} query parameters")
    if problems:
        c.add("TECH-URL-HYGIENE", "The URL " + ", ".join(problems) + ".", [r.final_url])

    # --- presentation ------------------------------------------------------------------
    if path in ("", "/") and not p.has_favicon:
        c.add("TECH-FAVICON", "No <link rel=\"icon\"> on the home page.", ["No rel=icon link found"])
    og_missing = [k for k in ("og:title", "og:description", "og:image") if not p.meta.get(k)]
    if og_missing:
        c.add("TECH-OG", "Missing: " + ", ".join(og_missing) + ".", [f"Missing {k}" for k in og_missing])
    else:
        c.ok("TECH-OG", "og:title, og:description, og:image present")


def _norm(url: str) -> str:
    parts = urlsplit(url)
    path = parts.path or "/"
    if path != "/" and path.endswith("/"):
        path = path[:-1]
    return f"{parts.scheme}://{(parts.hostname or '').lower()}{path}?{parts.query}"
