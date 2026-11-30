"""On-page content quality checks.

These are deliberately conservative: they flag things a human editor would want to look at.
Claude adds the judgement layer (helpfulness, expertise, search intent) on top — see SKILL.md.
"""

from __future__ import annotations

import re
from collections import Counter

from ..classify import ARTICLE_TYPES, all_types, page_kind
from ..context import PageContext
from ..findings import Collector
from ..htmlparse import words

STOP = set(
    """a an the and or but if of to in on at by for with from as is are was were be been being it its this that these
    those you your we our they their he she his her them i me my not no yes do does did have has had will would can could
    should may might must shall about into over under than then there here what which who whom whose when where why how
    all any each few more most other some such only own same so too very just also up down out off again further once
    il lo la i gli le un una uno di da del della dei delle in con su per tra fra che non e è sono come più anche
    der die das und ist ein eine zu den mit von auf für nicht sich des dem im
    le la les un une des et est en du dans pour pas que qui sur au avec
    el los las y es en un una que por con para del se no""".split()
)
VAGUE_ANCHORS = {
    "click here", "here", "read more", "more", "learn more", "this", "link", "this link", "continue",
    "clicca qui", "qui", "leggi di più", "scopri di più", "hier", "mehr", "ici", "en savoir plus", "aquí", "leer más",
}
PLACEHOLDER_RE = re.compile(r"\b(lorem ipsum|dolor sit amet|coming soon|under construction|sample page|hello world!|your text here|insert text)\b", re.I)


def syllables(word: str) -> int:
    w = word.lower()
    if len(w) <= 3:
        return 1
    w = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", w)
    w = re.sub(r"^y", "", w)
    return max(1, len(re.findall(r"[aeiouy]{1,2}", w)))


def flesch(text: str) -> float | None:
    sentences = [s for s in re.split(r"[.!?]+(?:\s|$)", text) if len(words(s)) >= 3]
    ws = words(text)
    if len(sentences) < 3 or len(ws) < 100:
        return None
    syl = sum(syllables(w) for w in ws)
    return 206.835 - 1.015 * (len(ws) / len(sentences)) - 84.6 * (syl / len(ws))


def avg_sentence_len(text: str) -> float:
    sentences = [s for s in re.split(r"[.!?]+(?:\s|$)", text) if len(words(s)) >= 3]
    if not sentences:
        return 0.0
    return sum(len(words(s)) for s in sentences) / len(sentences)


def main_text(ctx: PageContext) -> str:
    page = ctx.rendered or ctx.page
    return "\n".join(page.paragraphs) if len(words(" ".join(page.paragraphs))) > 80 else page.text


def run(ctx: PageContext, c: Collector) -> None:
    c.touch("content")
    p = ctx.rendered or ctx.page
    if not ctx.response.ok and ctx.options.html_override is None:
        return
    kind = page_kind(p)

    # --- headings ------------------------------------------------------------
    h1s = [h for h in p.h1s if h]
    if not h1s:
        c.add("CONT-H1-MISSING", "The page has no visible H1 heading.", ["0 × <h1>"])
    elif len(h1s) > 1:
        c.add("CONT-H1-MULTIPLE", f"{len(h1s)} H1 headings found.", [f"H1: {h}" for h in h1s[:5]])
    else:
        c.ok("CONT-H1-MISSING", f"H1: {h1s[0]}")
    skips = []
    prev = 0
    for level, text in p.headings:
        if prev and level > prev + 1:
            skips.append(f"H{prev} → H{level} (“{text[:60]}”)")
        prev = level
    if skips:
        c.add("CONT-HEADING-SKIP", f"{len(skips)} jump(s) in heading levels.", skips[:6])

    # --- title vs h1 ---------------------------------------------------------
    if p.title and h1s:
        t = {w.lower() for w in words(p.title) if len(w) > 3 and w.lower() not in STOP}
        h = {w.lower() for w in words(h1s[0]) if len(w) > 3 and w.lower() not in STOP}
        if t and h and not (t & h):
            c.add("CONT-TITLE-H1-MISMATCH", "The title and H1 share no key words.", [f"Title: {p.title}", f"H1: {h1s[0]}"])

    # --- depth ----------------------------------------------------------------
    wc = p.word_count
    thresholds = {"article": 300, "product": 150, "home": 150, "category": 100, "local": 150, "contact": 40, "other": 200}
    need = thresholds.get(kind, 200)
    if wc < need:
        c.add(
            "CONT-THIN",
            f"About {wc} words of visible text — light for a {kind} page.",
            [f"Visible words: {wc}", f"Page type guess: {kind}", f"Rough guide for this type: {need}+ words of genuinely useful text"],
            severity="medium" if wc < need / 2 else "low",
        )
    else:
        c.ok("CONT-THIN", f"{wc} words")

    text = main_text(ctx)
    lang = (p.lang or "").lower()
    if lang.startswith("en") or (not lang and re.search(r"\b(the|and|of)\b", text[:2000], re.I)):
        score = flesch(text)
        if score is not None:
            asl = avg_sentence_len(text)
            if score < 30:
                c.add(
                    "CONT-READABILITY",
                    f"Flesch reading ease {score:.0f}/100 (very difficult).",
                    [f"Flesch reading ease: {score:.0f} (60–70 is plain English)", f"Average sentence length: {asl:.0f} words"],
                    severity="low",
                )
            else:
                c.ok("CONT-READABILITY", f"Flesch {score:.0f}, {asl:.0f} words/sentence")

    long_paras = [para for para in p.paragraphs if len(words(para)) > 150]
    if long_paras:
        c.add("CONT-LONG-PARAGRAPHS", f"{len(long_paras)} paragraph(s) over 150 words.", [f"{len(words(x))} words: “{x[:90]}…”" for x in long_paras[:3]])

    # --- keyword stuffing ----------------------------------------------------
    terms = [w.lower() for w in words(p.text) if len(w) >= 4 and w.lower() not in STOP and not w.isdigit()]
    if len(terms) >= 150:
        term, count = Counter(terms).most_common(1)[0]
        density = count / max(wc, 1)
        if density > 0.045 and count >= 15:
            c.add(
                "CONT-KEYWORD-STUFFING",
                f"“{term}” makes up {density:.1%} of all words.",
                [f"“{term}” × {count} in {wc} words ({density:.1%})"],
            )

    m = PLACEHOLDER_RE.search(p.text) or PLACEHOLDER_RE.search(p.title or "")
    if m:
        c.add("CONT-PLACEHOLDER", "Placeholder or template text found.", [f"Found: “{m.group(0)}”"])

    dup = [para for para, n in Counter(x for x in p.paragraphs if len(words(x)) >= 12).items() if n > 1]
    if dup:
        c.add("CONT-DUPLICATE-PARAGRAPHS", f"{len(dup)} paragraph(s) appear more than once.", [f"“{d[:100]}…”" for d in dup[:3]])

    # --- trust signals for articles -----------------------------------------
    if kind == "article":
        types = all_types(p)
        has_author = bool(p.meta.get("author")) or bool(re.search(r"\b(by|author|written by|di|von|par|por)\s+[A-Z][a-z]+", p.text)) or _schema_has(p, ARTICLE_TYPES, "author")
        if not has_author:
            c.add("CONT-NO-AUTHOR", "No author byline was detected on this article.", ["No author meta, byline or Article.author found"])
        has_date = bool(p.time_tags) or bool(p.meta.get("article:published_time")) or _schema_has(p, ARTICLE_TYPES, "datePublished")
        if not has_date:
            c.add("CONT-NO-DATE", "No publish/updated date was detected.", ["No <time>, article:published_time or datePublished"])
        _ = types

    # --- links ------------------------------------------------------------------
    internal = [l for l in p.links if l.internal]
    unique_internal = {l.url for l in internal}
    if len(unique_internal) < 3 and kind not in ("contact",):
        c.add("CONT-INTERNAL-LINKS", f"Only {len(unique_internal)} unique internal link(s).", [f"Internal links: {len(unique_internal)}"])
    else:
        c.ok("CONT-INTERNAL-LINKS", f"{len(unique_internal)} unique internal links")
    vague = [l for l in p.links if l.text.lower().strip(" .!→»›") in VAGUE_ANCHORS]
    empty = [l for l in p.links if not l.text]
    if vague or len(empty) >= 3:
        ev = [f"“{l.text}” → {l.url}" for l in vague[:6]] + [f"(no text) → {l.url}" for l in empty[:4]]
        c.add("CONT-ANCHOR-TEXT", f"{len(vague)} vague and {len(empty)} empty link label(s).", ev)


def _schema_has(page, types: set[str], prop: str) -> bool:
    from ..htmlparse import iter_schema_nodes, schema_types

    for block in page.jsonld:
        for node in iter_schema_nodes(block):
            if set(schema_types(node)) & types and node.get(prop):
                return True
    return False
