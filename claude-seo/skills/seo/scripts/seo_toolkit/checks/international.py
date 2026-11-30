"""International SEO: hreflang and language signals."""

from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor

from ..context import PageContext
from ..findings import Collector
from ..htmlparse import parse_html

ISO_639_1 = set(
    "aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es "
    "et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj "
    "kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv "
    "ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti "
    "tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu".split()
)
REGION_RE = re.compile(r"^[A-Za-z]{2}$|^\d{3}$")
SCRIPT_RE = re.compile(r"^[A-Za-z]{4}$")


def valid_code(code: str) -> tuple[bool, str]:
    if code.lower() == "x-default":
        return True, ""
    parts = code.replace("_", "-").split("-")
    if "_" in code:
        return False, f"“{code}” uses an underscore; use a hyphen ({code.replace('_', '-')})"
    lang = parts[0].lower()
    if lang not in ISO_639_1:
        return False, f"“{code}”: “{parts[0]}” is not an ISO 639-1 language code"
    rest = parts[1:]
    if rest and SCRIPT_RE.match(rest[0]):
        rest = rest[1:]
    if rest:
        region = rest[0]
        if region.upper() == "UK":
            return False, f"“{code}”: the region code for the United Kingdom is GB, not UK"
        if region.upper() == "EU" or not REGION_RE.match(region):
            return False, f"“{code}”: “{region}” is not an ISO 3166-1 alpha-2 region"
    return True, ""


def _norm(u: str) -> str:
    return u.rstrip("/")


def run(ctx: PageContext, c: Collector, force: bool = False) -> dict:
    p = ctx.page
    entries = list(p.hreflang)
    extras = {"hreflang": [{"lang": l, "url": u} for l, u in entries]}
    if not entries and not force:
        return extras
    c.touch("international")
    if not entries:
        return extras

    invalid = [msg for l, _ in entries for ok, msg in [valid_code(l)] if not ok]
    if invalid:
        c.add("INTL-HREFLANG-INVALID", f"{len(invalid)} invalid hreflang code(s).", invalid)
    else:
        c.ok("INTL-HREFLANG-INVALID", f"{len(entries)} valid codes")

    me = _norm(ctx.final_url)
    if not any(_norm(u) == me for _, u in entries):
        c.add("INTL-HREFLANG-SELF", "This page isn't listed in its own hreflang set.", [f"Page: {ctx.final_url}"] + [f"{l} → {u}" for l, u in entries[:6]])
    if not any(l.lower() == "x-default" for l, _ in entries):
        c.add("INTL-HREFLANG-XDEFAULT", "No x-default alternate.", [f"{len(entries)} hreflang entries, none x-default"])

    own_codes = [l for l, u in entries if _norm(u) == me]
    if p.lang and own_codes and not any(code.lower().split("-")[0] == p.lang.lower().split("-")[0] for code in own_codes if code.lower() != "x-default"):
        c.add("INTL-LANG-MISMATCH", "<html lang> and this page's own hreflang code disagree.", [f"<html lang=\"{p.lang}\">", f"Own hreflang: {', '.join(own_codes)}"])

    # reciprocity: fetch each alternate and confirm it links back
    if ctx.options.check_resources and ctx.options.html_override is None:
        targets = [(l, u) for l, u in entries if _norm(u) != me][: ctx.options.max_resource_checks]

        def check(item):
            lang, url = item
            r = ctx.fetcher.get(url)
            if r.error or r.status >= 400:
                return ("broken", f"{lang} → {url} → {r.error or 'HTTP ' + str(r.status)}")
            if r.redirects:
                return ("broken", f"{lang} → {url} redirects to {r.final_url}")
            alt = parse_html(r.text(), r.final_url)
            if not any(_norm(u2) == me for _, u2 in alt.hreflang):
                return ("noreturn", f"{lang} → {url} does not link back to {ctx.final_url}")
            return ("ok", "")

        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(check, targets))
        broken = [m for k, m in results if k == "broken"]
        noreturn = [m for k, m in results if k == "noreturn"]
        if broken:
            c.add("INTL-HREFLANG-BROKEN", f"{len(broken)} alternate URL(s) are broken or redirect.", broken)
        if noreturn:
            c.add("INTL-HREFLANG-RETURN", f"{len(noreturn)} alternate(s) don't link back.", noreturn)
        if targets and not broken and not noreturn:
            c.ok("INTL-HREFLANG-RETURN", f"All {len(targets)} alternates link back")
    return extras
