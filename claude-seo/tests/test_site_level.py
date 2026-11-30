import json

import pytest

from seo_toolkit.cli import run_sitemap
from seo_toolkit.context import Options
from seo_toolkit.crawl import audit


@pytest.fixture(scope="module")
def site_audit(site):
    return audit(site + "/", max_pages=20, progress=False)


def ids(report):
    return {f["id"] for f in report["findings"]}


def test_sitemap_command(site):
    rep = run_sitemap(site + "/", Options())
    found = ids(rep)
    assert {"SITEMAP-BAD-URLS", "SITEMAP-LASTMOD", "ROBOTS-BLOCKS-ASSETS", "ROBOTS-INVALID"} <= found
    bad = next(f for f in rep["findings"] if f["id"] == "SITEMAP-BAD-URLS")
    ev = " ".join(bad["evidence"])
    assert "/missing → HTTP 404" in ev and "/old-page → redirects" in ev and "noindex" in ev
    lastmod = next(f for f in rep["findings"] if f["id"] == "SITEMAP-LASTMOD")
    assert "future" in " ".join(lastmod["evidence"])
    assert rep["extras"]["sitemap_url_count"] == 7


def test_audit_crawls_and_dedupes(site_audit):
    urls = [p["final_url"] for p in site_audit["pages"]]
    assert len(urls) == len(set(urls)), "each final URL should be analysed once"
    assert any(u.endswith("/blog/sourdough-guide") for u in urls)
    assert site_audit["crawl"]["pages_crawled"] == len(urls)


def test_audit_site_patterns(site_audit):
    found = ids(site_audit)
    assert {"SITE-BROKEN-LINKS", "SITE-REDIRECT-LINKS", "SITEMAP-BAD-URLS"} <= found
    broken = next(f for f in site_audit["findings"] if f["id"] == "SITE-BROKEN-LINKS")
    assert "/missing" in " ".join(broken["evidence"])


def test_audit_merges_per_page_findings(site_audit):
    https = next(f for f in site_audit["findings"] if f["id"] == "TECH-HTTPS")
    assert len(https["urls"]) > 1
    assert https["detail"].startswith("Affects")
    assert len({f["id"] for f in site_audit["findings"]}) == len(site_audit["findings"])


def test_audit_downgrades_intentional_noindex(site_audit):
    f = next(f for f in site_audit["findings"] if f["id"] == "TECH-NOINDEX")
    assert f["severity"] == "medium"
    # 404 pages are reported via broken links, not as a page-level critical
    assert "TECH-STATUS" not in ids(site_audit)


def test_audit_respects_max_pages(site):
    rep = audit(site + "/", max_pages=3, progress=False)
    assert rep["crawl"]["pages_crawled"] <= 3


def test_audit_report_is_json_serialisable(site_audit):
    json.dumps(site_audit)
