"""Local SEO checks (businesses that serve customers at a location or in an area)."""

from __future__ import annotations

from ..classify import ADDRESS_RE, LOCAL_TYPES, PHONE_RE, local_signals
from ..context import PageContext
from ..findings import Collector
from ..htmlparse import iter_schema_nodes, schema_types


def run(ctx: PageContext, c: Collector, force: bool = False) -> dict:
    p = ctx.rendered or ctx.page
    signals = local_signals(p)
    extras = {"local_signals": signals}
    if not force and not signals:
        return extras  # not a local business page; don't score it
    c.touch("local")

    nodes = [n for b in p.jsonld for n in iter_schema_nodes(b) if set(schema_types(n)) & LOCAL_TYPES]
    if not nodes:
        c.add("LOCAL-SCHEMA", "No LocalBusiness-type structured data found.", ["Local signals: " + (", ".join(signals) or "none (checked because you asked for a local audit)")])
    else:
        n = nodes[0]
        missing = [k for k in ("name", "address", "telephone", "openingHoursSpecification", "geo", "url") if not n.get(k) and not (k == "openingHoursSpecification" and n.get("openingHours"))]
        addr = n.get("address")
        if isinstance(addr, dict):
            missing += [f"address.{k}" for k in ("streetAddress", "addressLocality", "postalCode", "addressCountry") if not addr.get(k)]
        if missing:
            sev = "high" if {"name", "address"} & set(missing) else "medium"
            c.add("LOCAL-SCHEMA-FIELDS", f"{'/'.join(schema_types(n))} markup is missing: {', '.join(missing)}.", [f"Missing: {m}" for m in missing], severity=sev)
        else:
            c.ok("LOCAL-SCHEMA-FIELDS", "LocalBusiness has name, address, phone, hours, geo, url")

    has_phone = bool(p.tel_links) or bool(PHONE_RE.search(p.text))
    has_addr = bool(p.address_blocks) or bool(ADDRESS_RE.search(p.text))
    if not (has_phone and has_addr):
        missing = [x for x, ok in (("phone number", has_phone), ("street address", has_addr)) if not ok]
        c.add("LOCAL-NAP", "Not found as text on the page: " + " and ".join(missing) + ".", [f"Missing: {m}" for m in missing])
    else:
        c.ok("LOCAL-NAP", "Phone and address visible")
    if has_phone and not p.tel_links:
        c.add("LOCAL-TEL-LINK", "A phone number is shown but isn't a tap-to-call link.", ["No <a href=\"tel:…\"> found"])
    if not any("google." in u and "/maps" in u or "maps.app.goo.gl" in u or "maps.google" in u for u in p.iframes + [l.url for l in p.links]):
        c.add("LOCAL-MAP", "No map embed or directions link found.", ["No Google Maps iframe/link"])
    return extras
