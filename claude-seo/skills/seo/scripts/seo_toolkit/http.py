"""Small HTTP client built on urllib: records redirect chains, timing and headers."""

from __future__ import annotations

import gzip
import os
import re
import socket
import ssl
import time
import urllib.error
import urllib.request
import zlib
from dataclasses import dataclass, field
from urllib.parse import urljoin, urlsplit

from . import __version__

USER_AGENT = os.environ.get(
    "SEO_USER_AGENT",
    f"Mozilla/5.0 (compatible; OpenSEOAudit/{__version__}; Claude Code SEO plugin)",
)
MAX_BYTES = int(os.environ.get("SEO_MAX_BYTES", str(5 * 1024 * 1024)))
TIMEOUT = float(os.environ.get("SEO_TIMEOUT", "20"))
MAX_REDIRECTS = 10


@dataclass
class Response:
    url: str
    final_url: str
    status: int
    headers: dict[str, str] = field(default_factory=dict)
    body: bytes = b""
    redirects: list[tuple[str, int]] = field(default_factory=list)  # (url, status) hops
    elapsed_ms: int = 0
    ttfb_ms: int = 0
    error: str | None = None
    truncated: bool = False
    fetcher: str = "urllib"
    rendered: bool = False

    @property
    def ok(self) -> bool:
        return self.error is None and 200 <= self.status < 300

    @property
    def content_type(self) -> str:
        return self.headers.get("content-type", "").lower()

    @property
    def is_html(self) -> bool:
        ct = self.content_type
        return "html" in ct or (not ct and self.body.lstrip()[:15].lower().startswith((b"<!doctype", b"<html")))

    def header(self, name: str) -> str | None:
        return self.headers.get(name.lower())

    def text(self) -> str:
        charset = None
        m = re.search(r"charset=([\w-]+)", self.content_type)
        if m:
            charset = m.group(1)
        else:
            m = re.search(rb"<meta[^>]+charset=[\"']?([\w-]+)", self.body[:4096], re.I)
            if m:
                charset = m.group(1).decode("ascii", "ignore")
        for enc in filter(None, [charset, "utf-8", "latin-1"]):
            try:
                return self.body.decode(enc)
            except (LookupError, UnicodeDecodeError):
                continue
        return self.body.decode("utf-8", "replace")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    bundle = os.environ.get("SSL_CERT_FILE") or os.environ.get("REQUESTS_CA_BUNDLE")
    if bundle and os.path.exists(bundle):
        ctx.load_verify_locations(bundle)
    return ctx


_OPENER = urllib.request.build_opener(
    _NoRedirect, urllib.request.HTTPSHandler(context=_ssl_context())
)


def _decode(body: bytes, encoding: str) -> bytes:
    encoding = (encoding or "").lower()
    try:
        if encoding == "gzip":
            return gzip.decompress(body)
        if encoding == "deflate":
            try:
                return zlib.decompress(body)
            except zlib.error:
                return zlib.decompress(body, -zlib.MAX_WBITS)
    except (OSError, zlib.error, EOFError):
        return body
    return body


def request(
    url: str,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    data: bytes | None = None,
    max_bytes: int = MAX_BYTES,
    timeout: float = TIMEOUT,
    follow: bool = True,
) -> Response:
    """Fetch a URL, following redirects manually so every hop is recorded."""
    hops: list[tuple[str, int]] = []
    current = url
    started = time.monotonic()
    base_headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Encoding": "gzip, deflate",
        "Accept-Language": os.environ.get("SEO_ACCEPT_LANGUAGE", "en;q=0.9,*;q=0.5"),
    }
    base_headers.update(headers or {})
    for _ in range(MAX_REDIRECTS + 1):
        req = urllib.request.Request(current, method=method, headers=base_headers, data=data)
        t0 = time.monotonic()
        try:
            resp = _OPENER.open(req, timeout=timeout)
            status = resp.status
        except urllib.error.HTTPError as err:  # 3xx (no redirect handler) and 4xx/5xx land here
            resp = err
            status = err.code
        except (urllib.error.URLError, socket.timeout, TimeoutError, ssl.SSLError, ConnectionError, ValueError) as err:
            reason = getattr(err, "reason", err)
            return Response(
                url=url, final_url=current, status=0, redirects=hops,
                elapsed_ms=int((time.monotonic() - started) * 1000), error=str(reason),
            )
        ttfb = int((time.monotonic() - t0) * 1000)
        hdrs = {k.lower(): v for k, v in resp.headers.items()}
        location = hdrs.get("location")
        if follow and status in (301, 302, 303, 307, 308) and location:
            hops.append((current, status))
            try:
                resp.close()
            except Exception:
                pass
            current = urljoin(current, location)
            if status == 303:
                method, data = "GET", None
            continue
        truncated = False
        body = b""
        if method != "HEAD":
            try:
                body = resp.read(max_bytes + 1)
            except Exception as err:  # partial reads, resets
                return Response(
                    url=url, final_url=current, status=status, headers=hdrs, redirects=hops,
                    elapsed_ms=int((time.monotonic() - started) * 1000), ttfb_ms=ttfb, error=f"read failed: {err}",
                )
            if len(body) > max_bytes:
                body, truncated = body[:max_bytes], True
            body = _decode(body, hdrs.get("content-encoding", ""))
        try:
            resp.close()
        except Exception:
            pass
        return Response(
            url=url, final_url=current, status=status, headers=hdrs, body=body, redirects=hops,
            elapsed_ms=int((time.monotonic() - started) * 1000), ttfb_ms=ttfb, truncated=truncated,
        )
    return Response(
        url=url, final_url=current, status=0, redirects=hops,
        elapsed_ms=int((time.monotonic() - started) * 1000), error=f"more than {MAX_REDIRECTS} redirects",
    )


def resource_size(url: str, timeout: float = 10) -> tuple[int, int | None, str]:
    """Return (status, bytes or None, content-type) for a sub-resource without downloading it all."""
    r = request(url, method="HEAD", timeout=timeout)
    if r.error or r.status in (403, 405, 501) or "content-length" not in r.headers:
        r = request(url, headers={"Range": "bytes=0-0"}, max_bytes=1024, timeout=timeout)
        rng = r.headers.get("content-range", "")
        if "/" in rng and rng.rsplit("/", 1)[1].isdigit():
            return r.status, int(rng.rsplit("/", 1)[1]), r.content_type
    length = r.headers.get("content-length")
    size = int(length) if length and length.isdigit() else None
    if size is None and r.body and not r.truncated and r.status == 200:
        size = len(r.body)
    return r.status, size, r.content_type


def origin(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}"


def normalize_input_url(raw: str) -> str:
    raw = raw.strip().strip("<>\"'")
    if not re.match(r"^https?://", raw, re.I):
        raw = "https://" + raw
    parts = urlsplit(raw)
    path = parts.path or "/"
    query = f"?{parts.query}" if parts.query else ""
    return f"{parts.scheme.lower()}://{parts.netloc.lower()}{path}{query}"
