"""Site-level crawlability: robots.txt and XML sitemaps."""

from __future__ import annotations

import gzip
import re
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import urlsplit

from .. import http
from ..context import Fetcher
from ..findings import Collector
from ..htmlparse import parse_html

LASTMOD_RE = re.compile(r"^\d{4}-\d{2}-\d{2}([Tt]\d{2}:\d{2}(:\d{2}(\.\d+)?)?([Zz]|[+-]\d{2}:\d{2})?)?$")
MAX_SITEMAPS = 25


def check_robots(fetcher: Fetcher, url: str, c: Collector) -> dict:
    c.touch("crawlability")
    root = http.origin(url)
    robots, status, error = fetcher.robots(url)
    extras = {"robots_url": root + "/robots.txt", "robots_status": status}
    if error:
        c.add("ROBOTS-ERROR", f"robots.txt could not be fetched: {error}.", [f"GET {root}/robots.txt → {error}"], severity="medium")
        return extras
    if status >= 500 or status == 429:
        c.add("ROBOTS-ERROR", f"robots.txt returned HTTP {status}.", [f"GET {root}/robots.txt → {status}"])
        return extras
    if robots is None:
        c.add("ROBOTS-MISSING", f"robots.txt returned HTTP {status}.", [f"GET {root}/robots.txt → {status}"])
        return extras
    c.ok("ROBOTS-MISSING", "robots.txt found")
    extras["robots_sitemaps"] = robots.sitemaps
    for agent in ("Googlebot", "Bingbot"):
        group = robots.group_for(agent)
        if group and any(not allow and pat == "/" for allow, pat in group.rules) and not any(allow and pat in ("/", "/$") for allow, pat in group.rules):
            c.add("ROBOTS-DISALLOW-ALL", f"robots.txt disallows the whole site for {agent}.", [f"User-agent: {', '.join(group.agents)}", "Disallow: /"])
            break
    else:
        c.ok("ROBOTS-DISALLOW-ALL", "Site is crawlable")
    blocked_assets = []
    group = robots.group_for("Googlebot")
    if group:
        for allow, pat in group.rules:
            if not allow and re.search(r"(\.css|\.js|/assets/?|/static/?|/_next/?|/wp-includes/?|/wp-content/?|/build/?)(\$|\*|$)", pat):
                blocked_assets.append(f"Disallow: {pat}")
    if blocked_assets:
        c.add("ROBOTS-BLOCKS-ASSETS", "Rendering resources are blocked for Googlebot.", blocked_assets)
    if not robots.sitemaps:
        c.add("ROBOTS-NO-SITEMAP", "No Sitemap: line in robots.txt.", [f"{root}/robots.txt has no Sitemap directive"])
    if robots.invalid_lines:
        c.add("ROBOTS-INVALID", f"{len(robots.invalid_lines)} unsupported/invalid line(s).", robots.invalid_lines[:8])
    return extras


def _parse_xml(body: bytes):
    if body[:2] == b"\x1f\x8b":
        body = gzip.decompress(body)
    # strip namespaces so tags are simple
    root = ET.fromstring(body)
    for el in root.iter():
        if isinstance(el.tag, str) and "}" in el.tag:
            el.tag = el.tag.split("}", 1)[1]
    return root, len(body)


def discover_sitemaps(fetcher: Fetcher, url: str) -> list[str]:
    robots, _, _ = fetcher.robots(url)
    found = list(robots.sitemaps) if robots else []
    if not found:
        root = http.origin(url)
        for path in ("/sitemap.xml", "/sitemap_index.xml", "/sitemap-index.xml", "/wp-sitemap.xml"):
            r = fetcher.get(root + path, max_bytes=60 * 1024 * 1024)
            if r.status == 200 and b"<" in r.body[:200] and (b"urlset" in r.body[:2000] or b"sitemapindex" in r.body[:2000]):
                found.append(root + path)
                break
    return found


def collect_sitemap_urls(fetcher: Fetcher, start: list[str]) -> tuple[list[dict], list[dict], list[str]]:
    """Walk sitemap indexes. Returns (url entries, per-sitemap info, errors)."""
    entries: list[dict] = []
    info: list[dict] = []
    errors: list[str] = []
    queue = list(dict.fromkeys(start))
    seen: set[str] = set()
    while queue and len(seen) < MAX_SITEMAPS:
        sm = queue.pop(0)
        if sm in seen:
            continue
        seen.add(sm)
        r = fetcher.get(sm, max_bytes=60 * 1024 * 1024)
        if r.error or r.status != 200:
            errors.append(f"{sm} → {r.error or 'HTTP ' + str(r.status)}")
            continue
        try:
            root, size = _parse_xml(r.body)
        except (ET.ParseError, OSError, EOFError) as exc:
            errors.append(f"{sm} → not valid XML ({exc})")
            continue
        if root.tag == "sitemapindex":
            children = [el.findtext("loc", "").strip() for el in root.findall("sitemap")]
            info.append({"url": sm, "type": "index", "children": len(children), "bytes": size})
            queue.extend(ch for ch in children if ch)
        elif root.tag == "urlset":
            urls = root.findall("url")
            info.append({"url": sm, "type": "urlset", "urls": len(urls), "bytes": size})
            for el in urls:
                entries.append({"loc": el.findtext("loc", "").strip(), "lastmod": (el.findtext("lastmod") or "").strip(), "sitemap": sm})
        else:
            errors.append(f"{sm} → root element <{root.tag}> is not urlset or sitemapindex")
    return entries, info, errors


def check_sitemaps(fetcher: Fetcher, url: str, c: Collector, sample: int = 20) -> dict:
    c.touch("crawlability")
    sitemaps = discover_sitemaps(fetcher, url)
    extras: dict = {"sitemaps": [], "sitemap_url_count": 0}
    if not sitemaps:
        c.add("SITEMAP-MISSING", "No sitemap in robots.txt or at common locations.", ["Tried robots.txt Sitemap lines, /sitemap.xml, /sitemap_index.xml, /wp-sitemap.xml"])
        return extras
    entries, info, errors = collect_sitemap_urls(fetcher, sitemaps)
    extras["sitemaps"] = info
    extras["sitemap_url_count"] = len(entries)
    extras["sitemap_urls"] = [e["loc"] for e in entries]
    if errors:
        c.add("SITEMAP-ERROR", f"{len(errors)} sitemap file(s) couldn't be read.", errors[:10])
    if not entries:
        if not errors:
            c.add("SITEMAP-ERROR", "The sitemap contains no URLs.", [f"{s['url']}: 0 URLs" for s in info])
        return extras
    c.ok("SITEMAP-MISSING", f"{len(entries)} URLs in {len([i for i in info if i['type'] == 'urlset'])} sitemap file(s)")

    too_big = [f"{i['url']}: {i.get('urls', 0)} URLs, {i['bytes'] / 1048576:.1f} MB" for i in info if i.get("urls", 0) > 50000 or i["bytes"] > 50 * 1048576]
    if too_big:
        c.add("SITEMAP-LIMITS", "A sitemap file is over the protocol limits.", too_big)

    base = urlsplit(http.origin(url))
    foreign = [e["loc"] for e in entries if urlsplit(e["loc"]).netloc.lower() != base.netloc.lower() or urlsplit(e["loc"]).scheme != base.scheme]
    if foreign:
        c.add("SITEMAP-FOREIGN", f"{len(foreign)} URL(s) use a different host or protocol than {base.scheme}://{base.netloc}.", foreign[:8])

    locs = [e["loc"] for e in entries]
    dups = len(locs) - len(set(locs))
    if dups:
        c.add("SITEMAP-DUPLICATES", f"{dups} duplicate URL entr(y/ies).", [f"{len(locs)} entries, {len(set(locs))} unique"])

    lastmods = [e["lastmod"] for e in entries]
    now = datetime.now(timezone.utc)
    invalid = [m for m in lastmods if m and not LASTMOD_RE.match(m)]
    future = []
    for m in lastmods:
        if m and LASTMOD_RE.match(m):
            try:
                d = datetime.fromisoformat(m.replace("Z", "+00:00").replace("z", "+00:00"))
                if d.tzinfo is None:
                    d = d.replace(tzinfo=timezone.utc)
                if (d - now).days > 1:
                    future.append(m)
            except ValueError:
                invalid.append(m)
    missing = sum(1 for m in lastmods if not m)
    problems = []
    if invalid:
        problems.append(f"{len(invalid)} invalid lastmod value(s), e.g. “{invalid[0]}”")
    if future:
        problems.append(f"{len(future)} lastmod date(s) in the future, e.g. {future[0]}")
    if missing == len(lastmods):
        problems.append("no URL has a lastmod")
    elif len(lastmods) >= 20 and len({m[:10] for m in lastmods if m}) == 1:
        problems.append(f"all {len(lastmods)} URLs share the same lastmod ({lastmods[0][:10]}) — probably the generation date, not the content date")
    if problems:
        c.add("SITEMAP-LASTMOD", "lastmod values look unreliable.", problems)

    # sample URLs: are they 200, indexable and self-canonical?
    step = max(1, len(set(locs)) // sample)
    picks = list(dict.fromkeys(locs))[::step][:sample]

    def probe(u: str) -> str | None:
        r = fetcher.get(u, max_bytes=2 * 1024 * 1024)
        if r.error:
            return f"{u} → {r.error}"
        if r.redirects:
            return f"{u} → redirects ({r.redirects[0][1]}) to {r.final_url}"
        if r.status != 200:
            return f"{u} → HTTP {r.status}"
        if r.is_html:
            page = parse_html(r.text(), r.final_url)
            robots_meta = " ".join(page.meta.get("robots", []) + [r.header("x-robots-tag") or ""]).lower()
            if "noindex" in robots_meta:
                return f"{u} → noindex"
            if page.canonicals and page.canonicals[0].rstrip("/") != u.rstrip("/"):
                return f"{u} → canonical points to {page.canonicals[0]}"
        return None

    with ThreadPoolExecutor(max_workers=8) as pool:
        bad = [x for x in pool.map(probe, picks) if x]
    extras["sitemap_sampled"] = len(picks)
    if bad:
        sev = "high" if len(bad) / max(len(picks), 1) > 0.3 else "medium"
        c.add("SITEMAP-BAD-URLS", f"{len(bad)} of {len(picks)} sampled sitemap URLs aren't clean, indexable 200 pages.", bad[:12], severity=sev)
    else:
        c.ok("SITEMAP-BAD-URLS", f"All {len(picks)} sampled URLs are 200, indexable and self-canonical")
    return extras
