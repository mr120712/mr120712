"""AI search readiness (GEO): can AI assistants reach, read, understand and quote this page?

Most of this area is new and evidence is thinner than classic SEO. Each finding says so via its
`basis`. We separate *search/retrieval* crawlers (blocking them hides you from AI answers) from
*training* crawlers (blocking them is a policy choice and is never penalised).
"""

from __future__ import annotations

import re
from urllib.parse import urlsplit

from ..classify import LOCAL_TYPES, all_types
from ..http import origin
from ..context import PageContext
from ..findings import Collector
from ..htmlparse import words
from ..robots import AI_AGENTS

QUESTION_RE = re.compile(r"^(how|what|why|when|where|who|which|can|does|do|is|are|should|come|cosa|perché|quando|wie|was|warum|comment|pourquoi|qué|cómo)\b|\?$", re.I)
FACT_RE = re.compile(r"\b\d{1,3}(?:[.,]\d{3})*(?:[.,]\d+)?\s?(%|percent|per cent|km|kg|mb|gb|ms|hours?|days?|years?|€|\$|usd|eur)|\b(19|20)\d{2}\b", re.I)


def ai_access(ctx: PageContext) -> list[dict]:
    robots, status, _ = ctx.fetcher.robots(ctx.final_url)
    rows = []
    for agent, meta in AI_AGENTS.items():
        if robots is None:
            allowed, rule = True, ("no robots.txt" if status in (404, 410) else f"robots.txt HTTP {status}")
        else:
            allowed, rule = robots.matching_rule(ctx.final_url, agent)
            if rule is None:
                rule = "explicit group" if robots.has_specific_group(agent) else "no matching rule"
        rows.append({"agent": agent, **meta, "allowed": allowed, "rule": rule})
    return rows


def run(ctx: PageContext, c: Collector) -> dict:
    c.touch("geo")
    p = ctx.rendered or ctx.page
    raw = ctx.page
    extras: dict = {}
    if not ctx.response.ok and ctx.options.html_override is None:
        return extras

    # --- crawler access -----------------------------------------------------------
    if ctx.options.html_override is None:
        rows = ai_access(ctx)
        extras["ai_crawlers"] = rows
        blocked_search = [r for r in rows if not r["allowed"] and r["purpose"] in ("search", "user-fetch")]
        blocked_train = [r for r in rows if not r["allowed"] and r["purpose"] == "training"]
        if blocked_search:
            f = c.add(
                "GEO-SEARCH-BOT-BLOCKED",
                f"{len(blocked_search)} AI search/assistant crawler(s) can't fetch this page.",
                [f"{r['agent']} ({r['owner']}, {r['purpose']}) — {r['rule']}" for r in blocked_search],
                severity="high" if any(r["purpose"] == "search" for r in blocked_search) else "medium",
            )
            f.source = blocked_search[0]["doc"]  # cite the documentation of the crawler that's actually blocked
        else:
            c.ok("GEO-SEARCH-BOT-BLOCKED", "AI search crawlers are allowed")
        if blocked_train:
            c.add("GEO-TRAINING-BOTS", f"{len(blocked_train)} AI training crawler(s) are blocked.", [f"{r['agent']} ({r['owner']}) — {r['rule']}" for r in blocked_train])

        llms = ctx.fetcher.get(origin(ctx.final_url) + "/llms.txt", max_bytes=200_000)
        has_llms = llms.status == 200 and "html" not in llms.content_type and len(llms.body) > 20
        extras["llms_txt"] = has_llms
        if not has_llms:
            c.add("GEO-LLMS-TXT", "No /llms.txt file (optional).", [f"GET /llms.txt → {llms.status or llms.error}"])

    # --- raw HTML visibility --------------------------------------------------------
    raw_wc = raw.word_count
    from ..context import looks_js_shell

    js_only = looks_js_shell(raw) if ctx.rendered is None or ctx.rendered is raw else ctx.rendered.word_count > max(150, raw_wc * 3)
    if raw_wc < 80 and js_only:
        ev = [f"Words in raw HTML: {raw_wc}"]
        if ctx.rendered is not None and ctx.rendered is not raw:
            ev.append(f"Words after JS rendering: {ctx.rendered.word_count}")
        c.add("GEO-RAW-HTML", "AI fetchers that don't run JavaScript would see almost nothing.", ev)
    else:
        c.ok("GEO-RAW-HTML", f"{raw_wc} words available without JavaScript")

    # --- snippet controls ---------------------------------------------------------------
    d = ctx.robots_directives()
    limited = [x for x in d if x == "nosnippet" or re.fullmatch(r"max-snippet:\s*(0|[1-4]?\d)", x)]
    if limited:
        c.add("GEO-SNIPPET-BLOCKED", "Snippet restrictions limit how the page can appear in AI features.", sorted(limited))

    # --- structure & quotability ------------------------------------------------------------
    h2s = [t for lvl, t in p.headings if lvl in (2, 3)]
    questions = [h for h in h2s if QUESTION_RE.search(h.strip())]
    extras["question_headings"] = len(questions)
    if p.word_count >= 300 and len(h2s) < 2 and p.lists == 0 and p.tables == 0:
        c.add("GEO-STRUCTURE", "Long text with almost no subheadings, lists or tables.", [f"{p.word_count} words, {len(h2s)} H2/H3, {p.lists} lists, {p.tables} tables"])
    else:
        c.ok("GEO-STRUCTURE", f"{len(h2s)} H2/H3, {p.lists} lists, {p.tables} tables")

    if p.paragraphs:
        first = p.paragraphs[0]
        lead_words = len(words(first))
        if p.word_count >= 400 and (lead_words > 90 or lead_words < 8):
            c.add("GEO-ANSWER-FIRST", "The opening paragraph doesn't read like a short, direct answer.", [f"First paragraph: {lead_words} words — “{first[:120]}…”"])

    if p.word_count >= 300:
        facts = len(FACT_RE.findall(p.text))
        outbound = {l.url for l in p.links if not l.internal and not l.nofollow}
        extras["facts"] = facts
        extras["outbound_links"] = len(outbound)
        if facts < 3 and len(outbound) == 0:
            c.add("GEO-CITATIONS", "Few concrete numbers/dates and no outbound sources.", [f"Numeric facts detected: {facts}", f"Followed outbound links: {len(outbound)}"])

    # --- entity clarity ----------------------------------------------------------------------
    types = all_types(p)
    is_home = urlsplit(ctx.final_url).path in ("", "/")
    if is_home:
        has_org = bool(types & ({"Organization", "Corporation", "Person", "OnlineStore", "NGO", "EducationalOrganization"} | LOCAL_TYPES)) or any(
            t.endswith("Business") for t in types
        )
        has_same_as = '"sameAs"' in " ".join(p.jsonld_raw)
        if not has_org or not has_same_as:
            c.add(
                "GEO-ENTITY",
                "The home page doesn't describe the organisation in structured data" + (" with sameAs profile links." if has_org else "."),
                [f"Types found: {', '.join(sorted(types)) or 'none'}", f"sameAs present: {'yes' if has_same_as else 'no'}"],
            )
        else:
            c.ok("GEO-ENTITY", "Organization with sameAs")
    return extras
