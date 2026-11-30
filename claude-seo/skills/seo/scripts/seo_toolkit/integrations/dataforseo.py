"""Optional DataForSEO integration (paid API, billed per request by DataForSEO).

Set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD (API credentials from the DataForSEO dashboard).
All endpoints use HTTP Basic auth and a JSON *array* of task objects; the "live" endpoints return
results in the same response under tasks[0].result. A status_code of 20000 means success.
"""

from __future__ import annotations

import base64
import json
import os

from .. import http

API = os.environ.get("DATAFORSEO_API_URL", "https://api.dataforseo.com/v3")


# boolean "checks" whose True value indicates a problem
PROBLEM_PREFIXES = (
    "no_", "is_broken", "is_4xx", "is_5xx", "is_redirect", "has_render_blocking", "has_meta_refresh", "high_",
    "low_", "large_", "duplicate_", "title_too", "small_page", "deprecated", "has_frame", "https_to_http", "irrelevant_",
)


class DataForSEOError(RuntimeError):
    pass


def available() -> bool:
    return bool(os.environ.get("DATAFORSEO_LOGIN") and os.environ.get("DATAFORSEO_PASSWORD"))


def _post(path: str, task: dict, timeout: float = 90) -> dict:
    if not available():
        raise DataForSEOError("Set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD to use DataForSEO features.")
    token = base64.b64encode(f"{os.environ['DATAFORSEO_LOGIN']}:{os.environ['DATAFORSEO_PASSWORD']}".encode()).decode()
    r = http.request(
        f"{API}/{path}", method="POST", timeout=timeout,
        headers={"Authorization": f"Basic {token}", "Content-Type": "application/json", "Accept": "application/json"},
        data=json.dumps([task]).encode(),
    )
    if r.error:
        raise DataForSEOError(f"DataForSEO request failed: {r.error}")
    try:
        body = json.loads(r.text())
    except json.JSONDecodeError as exc:
        raise DataForSEOError(f"DataForSEO returned HTTP {r.status} and non-JSON body") from exc
    if r.status >= 400 or body.get("status_code") != 20000:
        raise DataForSEOError(f"DataForSEO error {body.get('status_code')}: {body.get('status_message')}")
    tasks = body.get("tasks") or []
    if not tasks or tasks[0].get("status_code") != 20000:
        t = tasks[0] if tasks else {}
        raise DataForSEOError(f"DataForSEO task error {t.get('status_code')}: {t.get('status_message')}")
    result = tasks[0].get("result") or []
    return {"cost": body.get("cost"), "result": result[0] if result else {}}


def serp(keyword: str, location_code: int = 2840, language_code: str = "en", device: str = "desktop", depth: int = 10, domain: str | None = None) -> dict:
    """Live Google organic results. location_code 2840 = United States (see DataForSEO locations list)."""
    data = _post("serp/google/organic/live/advanced", {
        "keyword": keyword, "location_code": location_code, "language_code": language_code, "device": device, "depth": depth,
    })
    res = data["result"]
    items = res.get("items") or []
    organic = [
        {"rank": it.get("rank_group"), "title": it.get("title"), "url": it.get("url"), "domain": it.get("domain"), "description": it.get("description")}
        for it in items if it.get("type") == "organic"
    ]
    features = sorted({it.get("type") for it in items if it.get("type") and it.get("type") != "organic"})
    out = {
        "keyword": keyword, "location_code": location_code, "language_code": language_code, "device": device,
        "results_count": res.get("se_results_count"), "serp_features": features, "organic": organic, "cost_usd": data["cost"],
    }
    if domain:
        d = domain.lower().removeprefix("www.")
        hits = [o for o in organic if (o["domain"] or "").lower().removeprefix("www.").endswith(d)]
        out["your_position"] = hits[0]["rank"] if hits else None
    return out


def backlinks(target: str) -> dict:
    data = _post("backlinks/summary/live", {"target": target, "include_subdomains": True})
    r = data["result"]
    keys = ["target", "rank", "backlinks", "referring_domains", "referring_main_domains", "referring_ips", "broken_backlinks",
            "broken_pages", "backlinks_spam_score", "external_links_count", "referring_domains_nofollow", "first_seen", "crawled_pages"]
    out = {k: r.get(k) for k in keys if k in r}
    out["cost_usd"] = data["cost"]
    return out


def onpage(url: str, enable_javascript: bool = False) -> dict:
    data = _post("on_page/instant_pages", {"url": url, "enable_javascript": enable_javascript})
    items = data["result"].get("items") or []
    if not items:
        return {"url": url, "cost_usd": data["cost"]}
    it = items[0]
    checks = it.get("checks") or {}
    meta = it.get("meta") or {}
    timing = it.get("page_timing") or {}
    return {
        "url": it.get("url", url),
        "status_code": it.get("status_code"),
        "onpage_score": it.get("onpage_score"),
        "title": meta.get("title"),
        "description": meta.get("description"),
        "internal_links": meta.get("internal_links_count"),
        "external_links": meta.get("external_links_count"),
        "images": meta.get("images_count"),
        "words": (meta.get("content") or {}).get("plain_text_word_count"),
        "timing_ms": {k: timing.get(k) for k in ("time_to_interactive", "dom_complete", "largest_contentful_paint", "first_input_delay", "duration_time") if k in timing},
        "failed_checks": sorted(k for k, v in checks.items() if v is True and k.startswith(PROBLEM_PREFIXES)),
        "cost_usd": data["cost"],
    }
