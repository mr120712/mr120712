"""Schema.org / structured data validation and drafting.

Required/recommended properties follow Google's structured data docs for each rich result type
(https://developers.google.com/search/docs/appearance/structured-data/search-gallery). A tuple
means "at least one of these". This is a fast first pass — always confirm with the Rich Results Test.
"""

from __future__ import annotations

import json
from urllib.parse import urlsplit

from ..classify import LOCAL_TYPES, all_types, page_kind
from ..context import PageContext
from ..findings import Collector
from ..htmlparse import iter_schema_nodes, schema_types

ARTICLE = {"required": [], "recommended": ["headline", "image", "datePublished", "dateModified", "author"]}
RULES: dict[str, dict[str, list]] = {
    "Article": ARTICLE, "NewsArticle": ARTICLE, "BlogPosting": ARTICLE,
    "Product": {"required": ["name", ("offers", "review", "aggregateRating")], "recommended": ["image", "description", "brand", ("sku", "gtin", "gtin13", "gtin12", "mpn"), "offers"]},
    "Offer": {"required": [("price", "priceSpecification"), "priceCurrency"], "recommended": ["availability", "url"]},
    "AggregateRating": {"required": ["ratingValue", ("ratingCount", "reviewCount")], "recommended": ["bestRating"]},
    "Review": {"required": ["author", "reviewRating"], "recommended": ["datePublished"]},
    "BreadcrumbList": {"required": ["itemListElement"], "recommended": []},
    "Organization": {"required": [], "recommended": ["name", "url", "logo", "sameAs"]},
    "LocalBusiness": {"required": ["name", "address"], "recommended": ["telephone", "url", "geo", "openingHoursSpecification", "image", "priceRange"]},
    "Event": {"required": ["name", "startDate", "location"], "recommended": ["description", "endDate", "image", "offers", "organizer", "eventStatus", "eventAttendanceMode"]},
    "Recipe": {"required": ["name", "image"], "recommended": ["author", "datePublished", "description", "recipeIngredient", "recipeInstructions", "totalTime", "recipeYield"]},
    "VideoObject": {"required": ["name", "thumbnailUrl", "uploadDate"], "recommended": ["description", "duration", ("contentUrl", "embedUrl")]},
    "JobPosting": {"required": ["title", "description", "datePosted", "hiringOrganization", ("jobLocation", "applicantLocationRequirements")], "recommended": ["validThrough", "employmentType", "baseSalary"]},
    "SoftwareApplication": {"required": ["name", "offers", ("aggregateRating", "review")], "recommended": ["applicationCategory", "operatingSystem"]},
    "Course": {"required": ["name", "description"], "recommended": ["provider", "offers"]},
    "FAQPage": {"required": ["mainEntity"], "recommended": []},
    "WebSite": {"required": [], "recommended": ["name", "url"]},
    "Person": {"required": ["name"], "recommended": ["url", "sameAs", "jobTitle"]},
    "Dataset": {"required": ["name", "description"], "recommended": ["license", "creator"]},
    "PostalAddress": {"required": [], "recommended": ["streetAddress", "addressLocality", "postalCode", "addressCountry"]},
}
for t in LOCAL_TYPES:
    RULES.setdefault(t, RULES["LocalBusiness"])
DEPRECATED = {
    "HowTo": "HowTo rich results were removed in 2023.",
    "FAQPage": "FAQ rich results are only shown for well-known government and health sites since 2023.",
}


def _missing(node: dict, props: list) -> list[str]:
    out = []
    for prop in props:
        if isinstance(prop, tuple):
            if not any(_present(node.get(p)) for p in prop):
                out.append(" or ".join(prop))
        elif not _present(node.get(prop)):
            out.append(prop)
    return out


def _present(v) -> bool:
    if v is None:
        return False
    if isinstance(v, str):
        return bool(v.strip())
    if isinstance(v, (list, dict)):
        return bool(v)
    return True


def _label(node: dict) -> str:
    types = "/".join(schema_types(node))
    name = node.get("name") or node.get("headline") or node.get("title") or ""
    if isinstance(name, (list, dict)):
        name = ""
    return f"{types}" + (f" “{str(name)[:50]}”" if name else "")


def validate_nodes(blocks: list) -> tuple[list[str], list[str], list[str], list[str]]:
    """Return (types found, required problems, recommended gaps, deprecated notes)."""
    found, req, rec, dep = [], [], [], []
    for block in blocks:
        for node in iter_schema_nodes(block):
            types = schema_types(node)
            found.extend(types)
            for t in types:
                rule = RULES.get(t)
                if t in DEPRECATED:
                    dep.append(f"{t}: {DEPRECATED[t]}")
                if not rule:
                    continue
                miss = _missing(node, rule["required"])
                if miss:
                    req.append(f"{_label(node)} — missing required: {', '.join(miss)}")
                gaps = _missing(node, rule["recommended"])
                if gaps:
                    rec.append(f"{_label(node)} — could add: {', '.join(gaps)}")
                if t == "BreadcrumbList":
                    items = node.get("itemListElement") or []
                    items = items if isinstance(items, list) else [items]
                    for i, item in enumerate(items):
                        if isinstance(item, dict):
                            bad = [k for k in ("position", "name") if not _present(item.get(k)) and not (k == "name" and isinstance(item.get("item"), dict) and item["item"].get("name"))]
                            if bad:
                                req.append(f"BreadcrumbList item {i + 1} — missing: {', '.join(bad)}")
                if t == "WebSite":
                    pa = node.get("potentialAction")
                    pas = pa if isinstance(pa, list) else [pa]
                    if any(isinstance(a, dict) and "SearchAction" in schema_types(a) for a in pas):
                        dep.append("WebSite SearchAction: the sitelinks search box was retired in November 2024; the markup is now ignored.")
                for key in ("image", "logo", "url"):
                    v = node.get(key)
                    if isinstance(v, str) and v and not v.startswith(("http://", "https://", "/")) and not v.startswith("data:"):
                        rec.append(f"{_label(node)} — {key} should be an absolute URL (got “{v[:60]}”)")
    return found, req, rec, dep


def _ctx_ok(block) -> bool:
    if isinstance(block, list):
        return all(_ctx_ok(b) for b in block if isinstance(b, dict))
    if not isinstance(block, dict):
        return True
    ctxv = block.get("@context")
    if isinstance(ctxv, list):
        ctxv = next((x for x in ctxv if isinstance(x, str)), "")
    if isinstance(ctxv, dict):
        ctxv = ctxv.get("@vocab", "")
    return isinstance(ctxv, str) and "schema.org" in ctxv


def run(ctx: PageContext, c: Collector) -> dict:
    c.touch("schema")
    p = ctx.rendered or ctx.page
    extras: dict = {"schema_types": [], "schema_drafts": []}
    if not ctx.response.ok and ctx.options.html_override is None:
        return extras
    for err in p.jsonld_errors:
        c.add("SCHEMA-INVALID-JSON", "A JSON-LD block could not be parsed, so search engines ignore it.", [err])

    blocks = p.jsonld
    if not blocks and not p.microdata_types and not p.rdfa_types:
        if not p.jsonld_errors:
            c.add("SCHEMA-NONE", "No JSON-LD, microdata or RDFa was found.", ["0 structured data items"])
    bad_ctx = [b for b in blocks if not _ctx_ok(b)]
    if bad_ctx:
        c.add("SCHEMA-CONTEXT", f"{len(bad_ctx)} JSON-LD block(s) lack a schema.org @context.", [json.dumps(b)[:140] for b in bad_ctx[:3]])

    found, req, rec, dep = validate_nodes(blocks)
    types = sorted(set(found) | set(p.microdata_types) | set(p.rdfa_types))
    extras["schema_types"] = types
    if types:
        c.ok("SCHEMA-NONE", "Found: " + ", ".join(types))
    if p.microdata_types or p.rdfa_types:
        extras["schema_note"] = "Microdata/RDFa found; only JSON-LD is validated property-by-property. Use the Rich Results Test for the rest."
    if req:
        c.add("SCHEMA-REQUIRED", f"{len(req)} item(s) are missing properties Google requires for rich results.", req)
    elif blocks:
        c.ok("SCHEMA-REQUIRED", "No required properties missing")
    if rec:
        c.add("SCHEMA-RECOMMENDED", f"{len(rec)} recommended propert(y/ies) could be added.", rec)
    if dep:
        c.add("SCHEMA-DEPRECATED", "Some markup no longer produces rich results.", sorted(set(dep)))

    # --- suggestions ------------------------------------------------------------
    kind = page_kind(p)
    have = all_types(p)
    want: list[str] = []
    if kind == "home" and not have & ({"Organization", "Corporation", "Person"} | LOCAL_TYPES):
        want.append("Organization")
    if kind == "home" and "WebSite" not in have:
        want.append("WebSite")
    if kind == "article" and not have & {"Article", "NewsArticle", "BlogPosting"}:
        want.append("Article")
    if kind == "product" and "Product" not in have:
        want.append("Product")
    depth = len([s for s in urlsplit(p.url).path.split("/") if s])
    if depth >= 2 and "BreadcrumbList" not in have and kind in ("article", "product", "category", "other"):
        c.add("SCHEMA-BREADCRUMB", "Inner page without BreadcrumbList markup.", [f"URL depth: {depth} segments"])
        want.append("BreadcrumbList")
    main = [t for t in want if t != "BreadcrumbList"]
    if main:
        article = "an" if kind[0] in "aeiou" else "a"
        c.add("SCHEMA-SUGGEST", f"Looks like {article} {kind} page; consider adding: {', '.join(main)}.", [f"Page type guess: {kind}", f"Existing types: {', '.join(types) or 'none'}"])
    extras["schema_drafts"] = [draft(t, ctx) for t in want]
    extras["page_kind"] = kind
    return extras


def draft(schema_type: str, ctx: PageContext) -> dict:
    """Build a starting-point JSON-LD object from what's on the page. Values in <ANGLE> need filling in."""
    p = ctx.rendered or ctx.page
    url = ctx.final_url
    root = f"{urlsplit(url).scheme}://{urlsplit(url).netloc}"
    site = p.meta_first("og:site_name") or (p.title or "").split("|")[-1].split(" - ")[-1].strip() or "<Organization name>"
    image = p.meta_first("og:image") or (p.images[0].url if p.images else "<https://… image URL>")
    desc = p.meta_first("description") or p.meta_first("og:description") or "<one-sentence description>"
    h1 = p.h1s[0] if p.h1s else (p.title or "<headline>")
    base = {"@context": "https://schema.org", "@type": schema_type}
    if schema_type == "Organization":
        base.update(name=site, url=root + "/", logo="<https://… square logo, at least 112×112 px>", sameAs=["<https://www.linkedin.com/company/…>", "<https://… other official profiles>"])
    elif schema_type == "WebSite":
        base.update(name=site, url=root + "/")
    elif schema_type == "Article":
        base.update(headline=h1[:110], image=[image], datePublished="<YYYY-MM-DD>", dateModified="<YYYY-MM-DD>", author=[{"@type": "Person", "name": "<Author name>", "url": "<https://… author page>"}])
    elif schema_type == "Product":
        base.update(name=h1, image=[image], description=desc, brand={"@type": "Brand", "name": "<Brand>"}, sku="<SKU>", offers={"@type": "Offer", "url": url, "price": "<0.00>", "priceCurrency": "<EUR|USD|…>", "availability": "https://schema.org/InStock"})
    elif schema_type == "BreadcrumbList":
        segs = [s for s in urlsplit(url).path.split("/") if s]
        items = [{"@type": "ListItem", "position": 1, "name": "Home", "item": root + "/"}]
        acc = root
        for i, s in enumerate(segs, start=2):
            acc += "/" + s
            item = {"@type": "ListItem", "position": i, "name": s.replace("-", " ").replace("_", " ").title()}
            if i < len(segs) + 1:
                item["item"] = acc
            items.append(item)
        items[-1]["name"] = h1[:80]
        base.update(itemListElement=items)
    elif schema_type == "LocalBusiness":
        base.update(name=site, url=root + "/", image=image, telephone=(p.tel_links[0] if p.tel_links else "<+1-555-…>"),
                    address={"@type": "PostalAddress", "streetAddress": "<street>", "addressLocality": "<city>", "postalCode": "<zip>", "addressCountry": "<US|IT|…>"},
                    geo={"@type": "GeoCoordinates", "latitude": "<lat>", "longitude": "<lng>"},
                    openingHoursSpecification=[{"@type": "OpeningHoursSpecification", "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], "opens": "09:00", "closes": "18:00"}])
    return base
