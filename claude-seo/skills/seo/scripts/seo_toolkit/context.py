"""Shared state for analysing a page: the fetch result, parsed HTML, robots.txt and a request cache."""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from urllib.parse import urlsplit

from . import http
from .htmlparse import PageData, parse_html
from .robots import Robots, parse_robots


@dataclass
class Options:
    check_resources: bool = True  # HEAD/range requests for images, canonical targets, hreflang targets
    max_resource_checks: int = 25
    fetcher: str = "auto"  # auto | urllib | firecrawl
    html_override: str | None = None  # analyse this HTML instead of fetching (offline/testing)


class Fetcher:
    """Thread-safe cache so robots.txt, sitemaps and repeated URLs are fetched once per run."""

    def __init__(self, options: Options | None = None):
        self.options = options or Options()
        self._cache: dict[tuple[str, str], http.Response] = {}
        self._robots: dict[str, tuple[Robots | None, int, str | None]] = {}
        self._lock = threading.Lock()

    def get(self, url: str, method: str = "GET", **kw) -> http.Response:
        key = (method, url)
        with self._lock:
            if key in self._cache:
                return self._cache[key]
        resp = http.request(url, method=method, **kw)
        with self._lock:
            self._cache[key] = resp
        return resp

    def page(self, url: str) -> http.Response:
        if self.options.fetcher == "firecrawl":
            from .integrations import firecrawl

            return firecrawl.scrape(url)
        return self.get(url)

    def robots(self, url: str) -> tuple[Robots | None, int, str | None]:
        """Return (parsed robots or None, status, error) for the URL's origin."""
        root = http.origin(url)
        with self._lock:
            if root in self._robots:
                return self._robots[root]
        resp = self.get(root + "/robots.txt")
        if resp.error:
            result = (None, 0, resp.error)
        elif resp.status == 200 and "html" not in resp.content_type:
            result = (parse_robots(resp.text()), 200, None)
        else:
            result = (None, resp.status, None)
        with self._lock:
            self._robots[root] = result
        return result

    def status_of(self, url: str) -> http.Response:
        """Cheap liveness check that follows redirects (HEAD, falling back to GET)."""
        r = self.get(url, method="HEAD")
        if r.error or r.status in (403, 405, 501):
            r = self.get(url, max_bytes=256 * 1024)
        return r


@dataclass
class PageContext:
    url: str
    response: http.Response
    page: PageData
    fetcher: Fetcher
    rendered: PageData | None = None  # JS-rendered DOM when Firecrawl is available
    notes: list[str] = field(default_factory=list)

    @property
    def final_url(self) -> str:
        return self.response.final_url

    @property
    def options(self) -> Options:
        return self.fetcher.options

    @property
    def host(self) -> str:
        return (urlsplit(self.final_url).hostname or "").lower()

    def robots_directives(self) -> set[str]:
        """Combine robots meta tags (generic + googlebot) and X-Robots-Tag into a set of directives."""
        values = []
        for key in ("robots", "googlebot"):
            values += self.page.meta.get(key, [])
        xrt = self.response.header("x-robots-tag")
        if xrt:
            for part in xrt.split(","):
                part = part.strip()
                # "googlebot: noindex" style scoping
                if ":" in part and part.split(":", 1)[0].strip().lower() not in ("max-snippet", "max-image-preview", "max-video-preview", "unavailable_after"):
                    agent, rest = part.split(":", 1)
                    if agent.strip().lower() not in ("googlebot", "*"):
                        continue
                    part = rest
                values.append(part)
        out = set()
        for v in values:
            for d in v.lower().replace(";", ",").split(","):
                d = d.strip()
                if d:
                    out.add(d)
        return out

    @property
    def indexable(self) -> bool:
        d = self.robots_directives()
        return self.response.ok and "noindex" not in d and "none" not in d


def build_context(url: str, fetcher: Fetcher | None = None) -> PageContext:
    fetcher = fetcher or Fetcher()
    opts = fetcher.options
    if opts.html_override is not None:
        resp = http.Response(
            url=url, final_url=url, status=200,
            headers={"content-type": "text/html; charset=utf-8"},
            body=opts.html_override.encode("utf-8"), fetcher="file",
        )
    else:
        resp = fetcher.page(url)
    page = parse_html(resp.text() if resp.body else "", resp.final_url)
    ctx = PageContext(url=url, response=resp, page=page, fetcher=fetcher)

    # Auto mode: if the raw HTML looks like an empty JS shell and Firecrawl is configured,
    # fetch a rendered copy so we can compare what crawlers with/without JS would see.
    if opts.fetcher == "auto" and opts.html_override is None and resp.ok and looks_js_shell(page):
        from .integrations import firecrawl

        if firecrawl.available():
            rendered = firecrawl.scrape(url)
            if rendered.ok:
                ctx.rendered = parse_html(rendered.text(), rendered.final_url)
                ctx.notes.append("Raw HTML looked empty, so a JavaScript-rendered copy was fetched via Firecrawl for comparison.")
        else:
            ctx.notes.append("Raw HTML looks like a JavaScript shell. Set FIRECRAWL_API_KEY to also analyse the rendered page.")
    elif opts.fetcher == "firecrawl":
        ctx.rendered = page
    return ctx


def looks_js_shell(page: PageData) -> bool:
    scripts = [s for s in page.scripts if s.src or (s.body and len(s.body) > 200)]
    return page.word_count < 80 and len(scripts) >= 1
