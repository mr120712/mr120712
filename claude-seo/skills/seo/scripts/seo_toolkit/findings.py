"""Findings, scoring and prioritisation."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field

from .catalog import CATEGORY_LABELS, CATEGORY_WEIGHTS, CHECKS

SEVERITIES = ("critical", "high", "medium", "low", "info")
PENALTY = {"critical": 30, "high": 15, "medium": 7, "low": 3, "info": 0}
EFFORT_COST = {"quick": 1, "moderate": 2, "significant": 3}
SEV_RANK = {s: i for i, s in enumerate(SEVERITIES)}


@dataclass
class Finding:
    id: str
    category: str
    severity: str
    title: str
    detail: str
    evidence: list[str]
    why: str
    basis: str
    source: str
    fix: str
    verify: str
    effort: str
    urls: list[str] = field(default_factory=list)
    priority: str = ""

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class Passed:
    id: str
    category: str
    title: str
    evidence: str = ""


class Collector:
    """Accumulates findings and passed checks for one analysis run."""

    def __init__(self, url: str):
        self.url = url
        self.findings: list[Finding] = []
        self.passed: list[Passed] = []
        self.categories: set[str] = set()

    def touch(self, category: str) -> None:
        self.categories.add(category)

    def add(
        self,
        check_id: str,
        detail: str,
        evidence: list[str] | str | None = None,
        severity: str | None = None,
        url: str | None = None,
        urls: list[str] | None = None,
    ) -> Finding:
        meta = CHECKS[check_id]
        if isinstance(evidence, str):
            evidence = [evidence]
        target = url or self.url
        f = Finding(
            id=check_id,
            category=meta["cat"],
            severity=severity or meta["sev"],
            title=meta["title"],
            detail=detail,
            evidence=[e for e in (evidence or []) if e][:25],
            why=meta["why"],
            basis=meta["basis"],
            source=meta["source"],
            fix=meta["fix"],
            verify=meta["verify"].replace("{url}", target),
            effort=meta["effort"],
            urls=urls if urls is not None else [target],
        )
        self.categories.add(f.category)
        self.findings.append(f)
        return f

    def ok(self, check_id: str, evidence: str = "") -> None:
        meta = CHECKS[check_id]
        self.categories.add(meta["cat"])
        self.passed.append(Passed(id=check_id, category=meta["cat"], title=meta["title"], evidence=evidence))


def priority_label(f: Finding) -> str:
    if f.severity == "critical" or (f.severity == "high" and f.effort == "quick"):
        return "Fix now"
    if f.severity in ("high", "medium"):
        return "Fix next"
    if f.severity == "low":
        return "Nice to have"
    return "FYI"


def sort_key(f: Finding, total_pages: int = 1):
    reach = len(f.urls) / max(total_pages, 1)
    impact = PENALTY[f.severity] * (0.6 + 0.4 * min(reach, 1.0))
    return (-impact / EFFORT_COST.get(f.effort, 2), SEV_RANK[f.severity], f.id)


def prioritise(findings: list[Finding], total_pages: int = 1) -> list[Finding]:
    for f in findings:
        f.priority = priority_label(f)
    return sorted(findings, key=lambda f: sort_key(f, total_pages))


def grade(score: int) -> str:
    if score >= 90:
        return "A"
    if score >= 80:
        return "B"
    if score >= 70:
        return "C"
    if score >= 60:
        return "D"
    return "F"


def score(findings: list[Finding], categories: set[str], total_pages: int = 1) -> dict:
    """Score each category from 100, minus severity penalties scaled by how many pages are affected.

    The overall score is the weighted average of the categories that were checked. Any critical
    issue caps the overall score at 69 (grade D) because one critical issue can make the whole
    page/site invisible regardless of how good everything else is.
    """
    per_cat: dict[str, float] = {c: 100.0 for c in categories}
    for f in findings:
        if f.category not in per_cat:
            per_cat[f.category] = 100.0
        reach = min(len(f.urls) / max(total_pages, 1), 1.0) if total_pages > 1 else 1.0
        per_cat[f.category] -= PENALTY[f.severity] * (0.5 + 0.5 * reach)
    cats = {}
    for c, v in per_cat.items():
        s = max(0, round(v))
        cats[c] = {"score": s, "grade": grade(s), "label": CATEGORY_LABELS.get(c, c)}
    if cats:
        total_w = sum(CATEGORY_WEIGHTS.get(c, 5) for c in cats)
        overall = round(sum(cats[c]["score"] * CATEGORY_WEIGHTS.get(c, 5) for c in cats) / total_w)
    else:
        overall = 0
    capped = False
    if any(f.severity == "critical" for f in findings) and overall > 69:
        overall, capped = 69, True
    counts = {s: sum(1 for f in findings if f.severity == s) for s in SEVERITIES}
    return {
        "overall": overall,
        "grade": grade(overall),
        "capped_by_critical": capped,
        "categories": dict(sorted(cats.items(), key=lambda kv: -CATEGORY_WEIGHTS.get(kv[0], 0))),
        "counts": counts,
    }
