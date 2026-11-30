"""Optional Firecrawl integration: fetch a JavaScript-rendered copy of a page.

Set FIRECRAWL_API_KEY. Uses POST https://api.firecrawl.dev/v2/scrape with formats ["rawHtml"].
Response: {"success": true, "data": {"rawHtml": "...", "metadata": {"statusCode": 200, "sourceURL": "...", "url": "..."}}}
Override the endpoint with FIRECRAWL_API_URL (e.g. for self-hosted Firecrawl).
"""

from __future__ import annotations

import json
import os

from .. import http


def available() -> bool:
    return bool(os.environ.get("FIRECRAWL_API_KEY"))


def scrape(url: str, timeout: float = 60) -> http.Response:
    key = os.environ.get("FIRECRAWL_API_KEY")
    if not key:
        return http.Response(url=url, final_url=url, status=0, error="FIRECRAWL_API_KEY is not set", fetcher="firecrawl")
    endpoint = os.environ.get("FIRECRAWL_API_URL", "https://api.firecrawl.dev/v2/scrape")
    payload = {"url": url, "formats": ["rawHtml"], "onlyMainContent": False, "blockAds": False}
    r = http.request(
        endpoint, method="POST", timeout=timeout,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "Accept": "application/json"},
        data=json.dumps(payload).encode(),
    )
    if r.error or r.status >= 400:
        msg = r.error or f"Firecrawl API HTTP {r.status}: {r.text()[:200]}"
        return http.Response(url=url, final_url=url, status=0, error=msg, fetcher="firecrawl")
    try:
        body = json.loads(r.text())
    except json.JSONDecodeError:
        return http.Response(url=url, final_url=url, status=0, error="Firecrawl returned non-JSON", fetcher="firecrawl")
    data = body.get("data") or {}
    meta = data.get("metadata") or {}
    html = data.get("rawHtml") or data.get("html") or ""
    status = int(meta.get("statusCode") or (200 if html else 0))
    final = meta.get("url") or meta.get("sourceURL") or url
    return http.Response(
        url=url, final_url=final, status=status,
        headers={"content-type": "text/html; charset=utf-8"},
        body=html.encode("utf-8"), elapsed_ms=r.elapsed_ms, fetcher="firecrawl", rendered=True,
        error=None if body.get("success", True) else str(body.get("error") or "Firecrawl error"),
    )
