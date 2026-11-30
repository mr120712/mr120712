"""End-to-end checks against the local fixture site (tests/fixtures/site), which has deliberate problems."""

import pytest

from seo_toolkit.analyze import analyze_page
from seo_toolkit.context import Options


def ids(report):
    return {f["id"] for f in report["findings"]}


def finding(report, fid):
    return next(f for f in report["findings"] if f["id"] == fid)


@pytest.fixture(scope="module")
def home(site):
    return analyze_page(site + "/", "page")


def test_home_page_report_shape(home, site):
    assert home["command"] == "page"
    assert 0 <= home["score"]["overall"] <= 100
    assert home["pages"][0]["status"] == 200
    for f in home["findings"]:
        for key in ("why", "fix", "verify", "source", "basis", "evidence", "priority"):
            assert f[key] is not None
        assert f["source"].startswith("https://")


def test_home_page_detects_planted_issues(home):
    found = ids(home)
    expected = {
        "TECH-HTTPS",              # served over http://
        "TECH-RENDER-BLOCKING",    # sync script in <head>
        "TECH-OG",                 # no og:image
        "IMG-LAZY-LCP",            # first image lazy-loaded
        "IMG-ALT-MISSING",         # IMG_1234.jpg without alt
        "IMG-ALT-POOR",            # alt="image"
        "IMG-HEAVY",               # hero.jpg is 450 KB
        "INTL-HREFLANG-INVALID",   # en-UK
        "INTL-HREFLANG-BROKEN",    # /uk/ 404
        "INTL-HREFLANG-RETURN",    # /it/ doesn't link back
        "INTL-HREFLANG-XDEFAULT",
        "LOCAL-SCHEMA-FIELDS",     # Bakery without telephone/geo/hours
        "GEO-SEARCH-BOT-BLOCKED",  # PerplexityBot disallowed
        "GEO-TRAINING-BOTS",       # GPTBot disallowed (info only)
        "CONT-ANCHOR-TEXT",        # "click here"
    }
    assert expected <= found, expected - found
    # things that are fine on the home page must not be flagged
    assert not found & {"TECH-NOINDEX", "TECH-CANONICAL-MISSING", "TECH-TITLE-MISSING", "TECH-VIEWPORT", "CONT-H1-MISSING", "SCHEMA-INVALID-JSON"}


def test_training_bot_block_is_info_not_penalised(home):
    f = finding(home, "GEO-TRAINING-BOTS")
    assert f["severity"] == "info" and f["priority"] == "FYI"
    assert "GPTBot" in " ".join(f["evidence"])
    blocked = finding(home, "GEO-SEARCH-BOT-BLOCKED")
    assert "PerplexityBot" in " ".join(blocked["evidence"]) and "GPTBot" not in " ".join(blocked["evidence"])


def test_findings_are_prioritised(home):
    order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    actionable = [f for f in home["findings"] if f["severity"] != "info"]
    # the first finding must be at least as severe as the last
    assert order[actionable[0]["severity"]] <= order[actionable[-1]["severity"]]
    assert {f["priority"] for f in actionable} <= {"Fix now", "Fix next", "Nice to have"}


def test_article_content_and_schema(site):
    rep = analyze_page(site + "/blog/sourdough-guide", "page")
    found = ids(rep)
    assert {"SCHEMA-INVALID-JSON", "SCHEMA-DEPRECATED", "CONT-HEADING-SKIP", "CONT-LONG-PARAGRAPHS",
            "CONT-NO-AUTHOR", "CONT-NO-DATE", "TECH-META-DESC-LENGTH", "SCHEMA-BREADCRUMB"} <= found
    err = finding(rep, "SCHEMA-INVALID-JSON")
    assert "line" in err["evidence"][0]
    drafts = {d["@type"] for d in rep["extras"]["schema_drafts"]}
    assert {"Article", "BreadcrumbList"} <= drafts


def test_product_page_ecommerce(site):
    rep = analyze_page(site + "/products/sourdough-loaf", "ecommerce")
    found = ids(rep)
    assert {"ECOM-OFFER", "ECOM-REVIEWS", "ECOM-BREADCRUMB"} <= found
    offer = finding(rep, "ECOM-OFFER")
    assert "priceCurrency" in offer["detail"] and offer["severity"] == "high"
    assert "ECOM-PRODUCT-SCHEMA" not in found


def test_schema_required_properties(site):
    rep = analyze_page(site + "/products/sourdough-loaf", "schema")
    assert "Offer — missing required: priceCurrency" in " ".join(finding(rep, "SCHEMA-REQUIRED")["evidence"])


def test_about_page_problems(site):
    rep = analyze_page(site + "/about", "page")
    found = ids(rep)
    assert {"CONT-H1-MULTIPLE", "CONT-PLACEHOLDER", "TECH-META-DESC-MISSING", "TECH-TITLE-LENGTH", "CONT-THIN"} <= found


def test_noindex_is_critical_and_caps_score(site):
    rep = analyze_page(site + "/noindex-page", "technical")
    f = finding(rep, "TECH-NOINDEX")
    assert f["severity"] == "critical"
    assert "TECH-NOFOLLOW-PAGE" in ids(rep)
    assert rep["score"]["overall"] <= 69


def test_status_404(site):
    rep = analyze_page(site + "/definitely-missing", "page")
    assert ids(rep) == {"TECH-STATUS"}
    assert rep["score"]["overall"] <= 69


def test_redirect_chain(site):
    rep = analyze_page(site + "/chain-a", "technical")
    found = ids(rep)
    assert {"TECH-REDIRECT-CHAIN", "TECH-TEMP-REDIRECT"} <= found
    assert len(rep["pages"][0]["redirects"]) == 2


def test_single_redirect_is_fine(site):
    rep = analyze_page(site + "/old-page", "technical")
    assert "TECH-REDIRECT-CHAIN" not in ids(rep)
    assert rep["pages"][0]["final_url"].endswith("/about")


def test_js_shell_detection(site):
    rep = analyze_page(site + "/spa", "technical")
    assert "TECH-JS-DEPENDENT" in ids(rep)
    geo = analyze_page(site + "/spa", "geo")
    assert "GEO-RAW-HTML" in ids(geo)


def test_short_static_page_is_not_flagged_as_js(site):
    geo = analyze_page(site + "/about", "geo")
    assert "GEO-RAW-HTML" not in ids(geo)


def test_robots_checks_in_technical(site):
    rep = analyze_page(site + "/", "technical")
    assert {"ROBOTS-BLOCKS-ASSETS", "ROBOTS-INVALID"} <= ids(rep)


def test_local_forced_on_page_without_signals(site):
    rep = analyze_page(site + "/about", "local")
    assert {"LOCAL-SCHEMA", "LOCAL-NAP"} <= ids(rep)
    assert "local" in rep["score"]["categories"]


def test_local_not_scored_without_signals_in_page_mode(site):
    rep = analyze_page(site + "/about", "page")
    assert "local" not in rep["score"]["categories"]


def test_offline_html_mode(site):
    html = open(__import__("os").path.join(__import__("os").path.dirname(__file__), "fixtures", "site", "about.html")).read()
    rep = analyze_page("https://example.com/about", "page", options=Options(html_override=html.replace("{BASE}", "https://example.com")))
    found = ids(rep)
    assert "CONT-PLACEHOLDER" in found
    # no network-dependent findings in offline mode
    assert not found & {"TECH-SLOW-TTFB", "GEO-LLMS-TXT", "IMG-HEAVY"}


def test_no_network_checks_option(site):
    rep = analyze_page(site + "/", "images", options=Options(check_resources=False))
    assert "IMG-HEAVY" not in ids(rep)
    assert "IMG-ALT-MISSING" in ids(rep)
