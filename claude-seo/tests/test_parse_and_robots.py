from seo_toolkit.htmlparse import iter_schema_nodes, parse_html, schema_types
from seo_toolkit.robots import parse_robots

HTML = """<!doctype html><html lang="en-GB"><head>
<meta charset="utf-8"><title>Hello &amp; welcome</title>
<meta name="description" content="A test page">
<meta name="robots" content="index, follow">
<link rel="canonical" href="/canonical-page">
<link rel="alternate" hreflang="fr" href="https://example.com/fr/">
<script src="/app.js"></script>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Acme"},{"@type":["Product","Thing"],"name":"Widget"}]}</script>
<script type="application/ld+json">{"broken": true,}</script>
</head><body>
<h1>Main heading</h1><p>First paragraph with some words.</p>
<h2>Sub</h2><p>Second paragraph.</p>
<script>var hidden = "should not count as text";</script>
<a href="/about">About</a> <a href="https://other.org/x" rel="nofollow sponsored">Other</a>
<a href="tel:+123">Call</a> <a href="#top">Top</a> <a href="https://www.example.com/y"><img src="/i.png" alt="Logo"></a>
<img src="/photo.jpg" width="10" height="10" loading="lazy"><img src="data:image/png;base64,AAA" alt="">
<div itemscope itemtype="https://schema.org/LocalBusiness"></div>
</body></html>"""


def test_parse_basics():
    p = parse_html(HTML, "https://example.com/page")
    assert p.lang == "en-GB"
    assert p.title == "Hello & welcome"
    assert p.meta_first("description") == "A test page"
    assert p.canonicals == ["https://example.com/canonical-page"]
    assert p.canonical_hrefs == ["/canonical-page"]
    assert p.hreflang == [("fr", "https://example.com/fr/")]
    assert p.headings == [(1, "Main heading"), (2, "Sub")]
    assert p.paragraphs[0] == "First paragraph with some words."
    assert "should not count" not in p.text
    assert p.charset == "utf-8"


def test_links_and_images():
    p = parse_html(HTML, "https://example.com/page")
    urls = {l.url: l for l in p.links}
    assert urls["https://example.com/about"].internal
    assert not urls["https://other.org/x"].internal and urls["https://other.org/x"].nofollow
    assert urls["https://www.example.com/y"].internal  # www. counts as same site
    assert urls["https://www.example.com/y"].text == "Logo"  # image alt used as anchor text
    assert p.tel_links == ["+123"]
    assert all(not l.url.endswith("#top") for l in p.links)
    photo = [i for i in p.images if i.src == "/photo.jpg"][0]
    assert photo.alt is None and photo.loading == "lazy" and photo.width == "10"
    assert p.scripts[0].in_head and p.scripts[0].src == "https://example.com/app.js"


def test_structured_data():
    p = parse_html(HTML, "https://example.com/page")
    assert len(p.jsonld) == 1 and len(p.jsonld_errors) == 1
    types = [t for b in p.jsonld for n in iter_schema_nodes(b) for t in schema_types(n)]
    assert types == ["Organization", "Product", "Thing"]
    assert p.microdata_types == ["LocalBusiness"]


def test_robots_longest_match_and_wildcards():
    r = parse_robots("""
User-agent: *
Disallow: /private
Allow: /private/public
Disallow: /*.pdf$
Disallow: /search?

User-agent: Googlebot
User-agent: Bingbot
Disallow: /no-google/

User-agent: googlebot
Allow: /no-google/except

Sitemap: https://example.com/sitemap.xml
""")
    assert r.sitemaps == ["https://example.com/sitemap.xml"]
    star = "SomeBot"
    assert not r.is_allowed("https://e.com/private/x", star)
    assert r.is_allowed("https://e.com/private/public/x", star)
    assert not r.is_allowed("https://e.com/files/a.pdf", star)
    assert r.is_allowed("https://e.com/files/a.pdf?x=1", star)
    assert not r.is_allowed("https://e.com/search?q=1", star)
    # Googlebot uses its own group (merged across both Googlebot groups), not '*'
    assert r.is_allowed("https://e.com/private/x", "Googlebot")
    assert not r.is_allowed("https://e.com/no-google/a", "Googlebot")
    assert r.is_allowed("https://e.com/no-google/except", "Googlebot")
    assert not r.is_allowed("https://e.com/no-google/a", "Bingbot")


def test_robots_tie_allow_wins_and_empty_disallow():
    r = parse_robots("User-agent: *\nDisallow: /page\nAllow: /page\n")
    assert r.is_allowed("https://e.com/page")
    r = parse_robots("User-agent: *\nDisallow:\n")
    assert r.is_allowed("https://e.com/anything")
    r = parse_robots("User-agent: *\nNoindex: /x\nFoo bar\n")
    assert r.invalid_lines == ["Noindex: /x", "Foo bar"]
