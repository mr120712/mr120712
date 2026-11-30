"""Compare a new run with an earlier JSON report: what got fixed, what's still open, what's new."""

from __future__ import annotations

from .catalog import CATEGORY_LABELS


def _key(f: dict) -> str:
    return f["id"]


def compare(before: dict, after: dict) -> dict:
    b = {_key(f): f for f in before["findings"] if f["severity"] != "info"}
    a = {_key(f): f for f in after["findings"] if f["severity"] != "info"}
    fixed = [b[k] for k in b if k not in a]
    new = [a[k] for k in a if k not in b]
    still = []
    improved = []
    for k in b.keys() & a.keys():
        nb, na = len(b[k]["urls"]), len(a[k]["urls"])
        if na < nb:
            improved.append({**a[k], "before_pages": nb, "after_pages": na})
        else:
            still.append(a[k])
    return {
        "target": after["target"],
        "command": after["command"],
        "before": {"generated_at": before["generated_at"], "score": before["score"]["overall"], "grade": before["score"]["grade"]},
        "after": {"generated_at": after["generated_at"], "score": after["score"]["overall"], "grade": after["score"]["grade"]},
        "delta": after["score"]["overall"] - before["score"]["overall"],
        "fixed": fixed,
        "improved": improved,
        "still_open": still,
        "new": new,
        "category_deltas": {
            c: after["score"]["categories"].get(c, {}).get("score", 0) - v["score"]
            for c, v in before["score"]["categories"].items()
            if c in after["score"]["categories"]
        },
    }


def to_markdown(diff: dict) -> str:
    d = diff
    arrow = "▲" if d["delta"] > 0 else ("▼" if d["delta"] < 0 else "■")
    out = [
        f"# Fix verification: {d['target']}",
        "",
        f"Score: **{d['before']['score']} ({d['before']['grade']}) → {d['after']['score']} ({d['after']['grade']})** {arrow} {d['delta']:+d}",
        f"*Before: {d['before']['generated_at']} · After: {d['after']['generated_at']} · Command: {d['command']}*",
        "",
    ]
    if d["category_deltas"]:
        out += ["| Area | Change |", "|---|---:|"] + [f"| {CATEGORY_LABELS.get(c, c)} | {v:+d} |" for c, v in d["category_deltas"].items()] + [""]
    out.append(f"## ✅ Fixed ({len(d['fixed'])})")
    out += [f"- **{f['title']}** (`{f['id']}`)" for f in d["fixed"]] or ["- Nothing resolved yet."]
    out.append("")
    if d["improved"]:
        out.append(f"## ↗ Improved ({len(d['improved'])})")
        out += [f"- **{f['title']}** (`{f['id']}`): {f['before_pages']} → {f['after_pages']} pages" for f in d["improved"]]
        out.append("")
    out.append(f"## ⏳ Still open ({len(d['still_open'])})")
    out += [f"- **{f['title']}** (`{f['id']}`) — {f['detail']}  \n  Check: {f['verify']}" for f in d["still_open"]] or ["- None."]
    out.append("")
    out.append(f"## 🆕 New since last run ({len(d['new'])})")
    out += [f"- **{f['title']}** (`{f['id']}`) — {f['detail']}" for f in d["new"]] or ["- None."]
    out.append("")
    out.append("*Some fixes (caches, CDNs, Google re-crawling) take time to show. If a fix is live but still flagged, purge caches and re-run.*")
    return "\n".join(out) + "\n"
