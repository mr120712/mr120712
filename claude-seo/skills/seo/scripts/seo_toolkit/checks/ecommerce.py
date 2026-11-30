"""E-commerce basics for product and category pages."""

from __future__ import annotations

from urllib.parse import parse_qsl, urlsplit

from ..classify import all_types, ecommerce_signals, page_kind
from ..context import PageContext
from ..findings import Collector
from ..htmlparse import iter_schema_nodes, schema_types

FACET_PARAMS = {"sort", "order", "orderby", "filter", "color", "colour", "size", "price", "page", "view", "brand", "limit", "dir"}


def _offers(node: dict) -> list[dict]:
    o = node.get("offers")
    if isinstance(o, dict):
        if "AggregateOffer" in schema_types(o):
            inner = o.get("offers")
            return ([o] + (inner if isinstance(inner, list) else [inner] if isinstance(inner, dict) else []))
        return [o]
    if isinstance(o, list):
        return [x for x in o if isinstance(x, dict)]
    return []


def run(ctx: PageContext, c: Collector, force: bool = False) -> dict:
    p = ctx.rendered or ctx.page
    signals = ecommerce_signals(p)
    kind = page_kind(p)
    extras = {"ecommerce_signals": signals}
    if not force and kind not in ("product", "category"):
        return extras
    c.touch("ecommerce")

    products = [n for b in p.jsonld for n in iter_schema_nodes(b) if "Product" in schema_types(n) or "ProductGroup" in schema_types(n)]
    if kind == "product" or force:
        if not products and "Product" not in all_types(p):
            c.add("ECOM-PRODUCT-SCHEMA", "This looks like a product page but has no Product markup.", ["Signals: " + (", ".join(signals) or "none")])
        for prod in products[:3]:
            offers = _offers(prod)
            if not offers:
                c.add("ECOM-OFFER", f"Product “{str(prod.get('name', ''))[:50]}” has no offers.", ["Product without offers"])
                continue
            o = offers[0]
            missing = []
            if not (o.get("price") or o.get("lowPrice") or o.get("priceSpecification")):
                missing.append("price")
            if not (o.get("priceCurrency") or isinstance(o.get("priceSpecification"), dict) and o["priceSpecification"].get("priceCurrency")):
                missing.append("priceCurrency")
            if not o.get("availability"):
                missing.append("availability")
            if missing:
                c.add("ECOM-OFFER", f"Offer is missing: {', '.join(missing)}.", [f"Missing offers.{m}" for m in missing],
                      severity="high" if "price" in missing or "priceCurrency" in missing else "medium")
            else:
                c.ok("ECOM-OFFER", f"price {o.get('price') or o.get('lowPrice')} {o.get('priceCurrency', '')}, {str(o.get('availability', '')).rsplit('/', 1)[-1]}")
            if not (prod.get("aggregateRating") or prod.get("review")):
                c.add("ECOM-REVIEWS", "No aggregateRating/review on the product.", ["Product without aggregateRating or review"])
        if "BreadcrumbList" not in all_types(p):
            c.add("ECOM-BREADCRUMB", "No BreadcrumbList on this product page.", ["No BreadcrumbList structured data"])

    # faceted URLs linked from this page that don't canonicalise
    facet_links = sorted({l.url for l in p.links if l.internal and any(k.lower() in FACET_PARAMS for k, _ in parse_qsl(urlsplit(l.url).query))})
    own_params = [k for k, _ in parse_qsl(urlsplit(ctx.final_url).query) if k.lower() in FACET_PARAMS]
    if own_params and ctx.page.canonicals and ctx.page.canonicals[0] == ctx.final_url:
        c.add("ECOM-PARAMS", "This filtered/sorted URL canonicalises to itself.", [f"Parameters: {', '.join(own_params)}", f"Canonical: {ctx.page.canonicals[0]}"])
    elif len(facet_links) >= 10:
        c.add("ECOM-PARAMS", f"{len(facet_links)} crawlable filter/sort links on this page.", facet_links[:8], severity="low")
    return extras
