"""Dependency-free HTML extraction for SEO analysis.

Uses only html.parser so the toolkit runs on any Python 3.9+ install.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

VOID = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
    "param", "source", "track", "wbr",
}
SKIP_TEXT = {"script", "style", "noscript", "template", "svg", "head", "title"}
BLOCK = {
    "p", "div", "section", "article", "main", "header", "footer", "nav", "aside",
    "li", "ul", "ol", "table", "tr", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6",
    "blockquote", "pre", "dd", "dt", "figure", "figcaption", "br", "form",
}


@dataclass
class Link:
    href: str
    url: str  # absolute, fragment stripped
    text: str
    rel: list[str]
    nofollow: bool
    internal: bool


@dataclass
class Image:
    src: str
    url: str
    alt: str | None
    width: str | None
    height: str | None
    loading: str | None
    srcset: str | None
    fetchpriority: str | None
    role: str | None
    in_picture: bool
    index: int


@dataclass
class Script:
    src: str | None
    type: str | None
    async_: bool
    defer: bool
    in_head: bool
    body: str = ""


@dataclass
class PageData:
    url: str
    lang: str | None = None
    title: str | None = None
    title_count: int = 0
    meta: dict[str, list[str]] = field(default_factory=dict)  # name/property -> contents
    http_equiv: dict[str, str] = field(default_factory=dict)
    charset: str | None = None
    canonicals: list[str] = field(default_factory=list)
    canonical_hrefs: list[str] = field(default_factory=list)  # as written in the HTML
    hreflang: list[tuple[str, str]] = field(default_factory=list)  # (lang, absolute url)
    headings: list[tuple[int, str]] = field(default_factory=list)
    links: list[Link] = field(default_factory=list)
    images: list[Image] = field(default_factory=list)
    scripts: list[Script] = field(default_factory=list)
    stylesheets_in_head: list[str] = field(default_factory=list)
    jsonld_raw: list[str] = field(default_factory=list)
    jsonld: list = field(default_factory=list)
    jsonld_errors: list[str] = field(default_factory=list)
    microdata_types: list[str] = field(default_factory=list)
    rdfa_types: list[str] = field(default_factory=list)
    text: str = ""
    paragraphs: list[str] = field(default_factory=list)
    lists: int = 0
    tables: int = 0
    iframes: list[str] = field(default_factory=list)
    has_favicon: bool = False
    base_href: str | None = None
    tel_links: list[str] = field(default_factory=list)
    mailto_links: list[str] = field(default_factory=list)
    resources: list[str] = field(default_factory=list)  # every src/href loaded as a sub-resource
    noscript_text: str = ""
    html_bytes: int = 0
    time_tags: list[str] = field(default_factory=list)
    address_blocks: list[str] = field(default_factory=list)

    def meta_first(self, key: str) -> str | None:
        values = self.meta.get(key.lower())
        return values[0] if values else None

    @property
    def word_count(self) -> int:
        return len(words(self.text))

    @property
    def h1s(self) -> list[str]:
        return [t for level, t in self.headings if level == 1]


WORD_RE = re.compile(r"[^\W_]+(?:['’-][^\W_]+)*", re.UNICODE)


def words(text: str) -> list[str]:
    return WORD_RE.findall(text)


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def same_site(a: str, b: str) -> bool:
    ha = (urlsplit(a).hostname or "").lower().removeprefix("www.")
    hb = (urlsplit(b).hostname or "").lower().removeprefix("www.")
    return ha == hb


def strip_fragment(url: str) -> str:
    return url.split("#", 1)[0]


class _Parser(HTMLParser):
    def __init__(self, page: PageData):
        super().__init__(convert_charrefs=True)
        self.p = page
        self.stack: list[str] = []
        self.in_head = True
        self.text_parts: list[str] = []
        self.noscript_parts: list[str] = []
        self.capture: list[dict] = []  # open capture frames: title, heading, a, script, p, address
        self.picture_depth = 0
        self.img_index = 0

    # --- helpers -------------------------------------------------------
    def _abs(self, href: str) -> str:
        base = self.p.base_href or self.p.url
        try:
            return strip_fragment(urljoin(base, href.strip()))
        except ValueError:
            return href

    def _skipping(self) -> bool:
        return any(t in SKIP_TEXT for t in self.stack)

    # --- parser callbacks ---------------------------------------------
    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v if v is not None else "") for k, v in attrs}
        if tag in ("body",) or (self.in_head and tag in BLOCK | {"img", "a", "span"}):
            self.in_head = False
        if tag not in VOID:
            self.stack.append(tag)
        if tag in BLOCK:
            self._push_text("\n")

        if tag == "html":
            self.p.lang = a.get("lang") or a.get("xml:lang") or None
        elif tag == "base" and a.get("href"):
            self.p.base_href = urljoin(self.p.url, a["href"])
        elif tag == "title" and not any(t == "svg" for t in self.stack[:-1]):
            self.p.title_count += 1
            self.capture.append({"kind": "title", "buf": []})
        elif tag == "meta":
            self._meta(a)
        elif tag == "link":
            self._link(a)
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.capture.append({"kind": "heading", "level": int(tag[1]), "buf": []})
        elif tag == "a":
            self.capture.append({"kind": "a", "attrs": a, "buf": [], "alt": []})
        elif tag == "img":
            self._img(a)
        elif tag == "source" and self.picture_depth:
            if a.get("srcset"):
                self.p.resources.append(self._abs(a["srcset"].split()[0]))
        elif tag == "picture":
            self.picture_depth += 1
        elif tag == "script":
            stype = (a.get("type") or "").lower() or None
            s = Script(
                src=self._abs(a["src"]) if a.get("src") else None,
                type=stype,
                async_="async" in a,
                defer="defer" in a or stype == "module",
                in_head=self.in_head,
            )
            self.p.scripts.append(s)
            if s.src:
                self.p.resources.append(s.src)
            self.capture.append({"kind": "script", "script": s, "buf": []})
        elif tag == "p":
            self.capture.append({"kind": "p", "buf": []})
        elif tag == "address":
            self.capture.append({"kind": "address", "buf": []})
        elif tag in ("ul", "ol"):
            self.p.lists += 1
        elif tag == "table":
            self.p.tables += 1
        elif tag == "iframe" and a.get("src"):
            self.p.iframes.append(self._abs(a["src"]))
        elif tag == "time":
            self.p.time_tags.append(a.get("datetime", ""))

        if a.get("itemtype"):
            self.p.microdata_types.extend(
                t.rsplit("/", 1)[-1] for t in a["itemtype"].split() if t
            )
        if a.get("typeof"):
            self.p.rdfa_types.extend(t.split(":")[-1] for t in a["typeof"].split())

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if tag in BLOCK:
            self._push_text("\n")
        if tag == "head":
            self.in_head = False
        if tag == "picture" and self.picture_depth:
            self.picture_depth -= 1
        # close the innermost matching capture frame
        kinds = {
            "title": "title", "a": "a", "script": "script", "p": "p", "address": "address",
            "h1": "heading", "h2": "heading", "h3": "heading", "h4": "heading",
            "h5": "heading", "h6": "heading",
        }
        kind = kinds.get(tag)
        if kind:
            for i in range(len(self.capture) - 1, -1, -1):
                if self.capture[i]["kind"] == kind:
                    frame = self.capture.pop(i)
                    self._close(frame)
                    break
        if tag in self.stack:
            # pop up to and including the matching tag (tolerates unclosed tags)
            while self.stack:
                if self.stack.pop() == tag:
                    break

    def handle_data(self, data):
        for frame in self.capture:
            frame["buf"].append(data)
        if "noscript" in self.stack:
            self.noscript_parts.append(data)
        if not self._skipping():
            self._push_text(data)

    def _push_text(self, s: str):
        self.text_parts.append(s)

    # --- element handlers --------------------------------------------
    def _meta(self, a):
        if a.get("charset"):
            self.p.charset = a["charset"].lower()
        key = (a.get("name") or a.get("property") or a.get("itemprop") or "").lower()
        if key:
            self.p.meta.setdefault(key, []).append(a.get("content", ""))
        if a.get("http-equiv"):
            self.p.http_equiv[a["http-equiv"].lower()] = a.get("content", "")
            if a["http-equiv"].lower() == "content-type" and "charset=" in a.get("content", ""):
                self.p.charset = a["content"].split("charset=")[-1].strip().lower()

    def _link(self, a):
        rel = (a.get("rel") or "").lower().split()
        href = a.get("href")
        if not href:
            return
        if "canonical" in rel:
            self.p.canonicals.append(self._abs(href))
            self.p.canonical_hrefs.append(href.strip())
        if "alternate" in rel and a.get("hreflang"):
            self.p.hreflang.append((a["hreflang"].strip(), self._abs(href)))
        if "icon" in rel or "apple-touch-icon" in rel:
            self.p.has_favicon = True
        if "stylesheet" in rel:
            self.p.resources.append(self._abs(href))
            media = (a.get("media") or "all").lower()
            if self.in_head and media in ("all", "screen", ""):
                self.p.stylesheets_in_head.append(self._abs(href))
        elif "preload" in rel or "modulepreload" in rel:
            self.p.resources.append(self._abs(href))

    def _img(self, a):
        src = a.get("src") or a.get("data-src") or ""
        if not src and a.get("srcset"):
            src = a["srcset"].split()[0]
        url = self._abs(src) if src and not src.startswith("data:") else src
        if url and not url.startswith("data:"):
            self.p.resources.append(url)
        img = Image(
            src=src,
            url=url,
            alt=a.get("alt") if "alt" in a else None,
            width=a.get("width"),
            height=a.get("height"),
            loading=(a.get("loading") or None),
            srcset=a.get("srcset") or None,
            fetchpriority=a.get("fetchpriority") or None,
            role=a.get("role") or None,
            in_picture=self.picture_depth > 0,
            index=self.img_index,
        )
        self.img_index += 1
        self.p.images.append(img)
        # alt text of an image inside a link counts as anchor text
        for frame in self.capture:
            if frame["kind"] == "a" and img.alt:
                frame["alt"].append(img.alt)

    def _close(self, frame):
        text = clean("".join(frame["buf"]))
        kind = frame["kind"]
        if kind == "title":
            if self.p.title is None:
                self.p.title = text
        elif kind == "heading":
            self.p.headings.append((frame["level"], text))
        elif kind == "p":
            if text:
                self.p.paragraphs.append(text)
        elif kind == "address":
            if text:
                self.p.address_blocks.append(text)
        elif kind == "script":
            s: Script = frame["script"]
            s.body = "".join(frame["buf"])
            if s.type == "application/ld+json":
                self.p.jsonld_raw.append(s.body)
        elif kind == "a":
            a = frame["attrs"]
            href = (a.get("href") or "").strip()
            if not href:
                return
            low = href.lower()
            if low.startswith("tel:"):
                self.p.tel_links.append(href[4:])
                return
            if low.startswith("mailto:"):
                self.p.mailto_links.append(href[7:])
                return
            if low.startswith(("javascript:", "data:")) or low.startswith("#"):
                return
            url = self._abs(href)
            if not url.startswith(("http://", "https://")):
                return
            rel = (a.get("rel") or "").lower().split()
            label = text or clean(" ".join(frame["alt"])) or clean(a.get("aria-label", "")) or clean(a.get("title", ""))
            self.p.links.append(
                Link(
                    href=href,
                    url=url,
                    text=label,
                    rel=rel,
                    nofollow="nofollow" in rel,
                    internal=same_site(url, self.p.url),
                )
            )

    def finish(self):
        raw = "".join(self.text_parts)
        lines = [clean(line) for line in raw.split("\n")]
        self.p.text = "\n".join(line for line in lines if line)
        self.p.noscript_text = clean(" ".join(self.noscript_parts))


def _load_jsonld(page: PageData) -> None:
    for raw in page.jsonld_raw:
        body = raw.strip()
        if not body:
            continue
        # tolerate HTML comments / CDATA wrappers that some CMSs emit
        body = re.sub(r"^\s*(<!--|<!\[CDATA\[)", "", body)
        body = re.sub(r"(-->|\]\]>)\s*$", "", body)
        try:
            page.jsonld.append(json.loads(body))
        except json.JSONDecodeError as exc:
            snippet = clean(body[max(0, exc.pos - 40): exc.pos + 40])
            page.jsonld_errors.append(f"{exc.msg} at line {exc.lineno} col {exc.colno}: …{snippet}…")


def parse_html(html: str, url: str) -> PageData:
    page = PageData(url=url, html_bytes=len(html.encode("utf-8", "ignore")))
    parser = _Parser(page)
    try:
        parser.feed(html)
        parser.close()
    except Exception:  # html.parser is forgiving; never let a bad page crash a run
        pass
    parser.finish()
    _load_jsonld(page)
    return page


def iter_schema_nodes(data) -> list[dict]:
    """Flatten JSON-LD (arrays, @graph, nested objects) into typed nodes."""
    out: list[dict] = []

    def walk(node, depth=0):
        if depth > 12:
            return
        if isinstance(node, list):
            for item in node:
                walk(item, depth + 1)
        elif isinstance(node, dict):
            if "@type" in node:
                out.append(node)
            for key, value in node.items():
                if key == "@context":
                    continue
                if isinstance(value, (dict, list)):
                    walk(value, depth + 1)

    walk(data)
    return out


def schema_types(node: dict) -> list[str]:
    t = node.get("@type")
    if isinstance(t, list):
        return [str(x).rsplit("/", 1)[-1] for x in t]
    return [str(t).rsplit("/", 1)[-1]] if t else []
