"""Export a JSON report to HTML, CSV, Markdown, Excel (.xlsx) or PDF.

HTML, CSV and Markdown need nothing extra. Excel needs `openpyxl`, PDF needs `reportlab`
(install both with `pip install openpyxl reportlab`, or run the installer with --with-reports).
"""

from __future__ import annotations

import csv
import html
import io
import os
import re

from . import report as md

SEV_COLOR = {"critical": "#c62828", "high": "#ef6c00", "medium": "#f9a825", "low": "#1565c0", "info": "#757575"}


class MissingDependency(RuntimeError):
    pass


def export(rep: dict, fmt: str, path: str) -> str:
    fmt = fmt.lower()
    os.makedirs(os.path.dirname(os.path.abspath(path)) or ".", exist_ok=True)
    if fmt in ("md", "markdown"):
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(md.to_markdown(rep, top=10))
    elif fmt == "html":
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(to_html(rep))
    elif fmt == "csv":
        with open(path, "w", encoding="utf-8", newline="") as fh:
            fh.write(to_csv(rep))
    elif fmt in ("xlsx", "excel"):
        to_xlsx(rep, path)
    elif fmt == "pdf":
        to_pdf(rep, path)
    else:
        raise ValueError(f"Unknown format {fmt!r}; choose md, html, csv, xlsx or pdf")
    return path


FIELDS = ["priority", "severity", "category", "id", "title", "detail", "pages", "effort", "evidence", "why", "basis", "source", "fix", "verify", "urls"]


def _row(f: dict) -> list[str]:
    return [
        f["priority"], f["severity"], f["category"], f["id"], f["title"], f["detail"], str(len(f["urls"])), f["effort"],
        "\n".join(f["evidence"]), f["why"], f["basis"], f["source"], f["fix"], f["verify"], "\n".join(f["urls"]),
    ]


def to_csv(rep: dict) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(FIELDS)
    for f in rep["findings"]:
        w.writerow(_row(f))
    return buf.getvalue()


def _code(text: str) -> str:
    """Escape text and turn `backtick` spans into <code>."""
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", html.escape(text))


def to_html(rep: dict) -> str:
    e = html.escape
    s = rep["score"]
    cats = "".join(
        f"<tr><td>{e(v['label'])}</td><td class=num>{v['score']}</td><td class=c>{v['grade']}</td>"
        f"<td><div class=bar><span style='width:{v['score']}%'></span></div></td></tr>"
        for v in s["categories"].values()
    )
    items = []
    for i, f in enumerate(rep["findings"], 1):
        ev = "".join(f"<li><code>{e(x)}</code></li>" for x in f["evidence"][:12])
        pages = ""
        if len(f["urls"]) > 1:
            pages = f"<p><b>Pages affected ({len(f['urls'])}):</b> " + ", ".join(e(u) for u in f["urls"][:8]) + ("…" if len(f["urls"]) > 8 else "") + "</p>"
        items.append(
            f"<details{' open' if i <= 5 else ''}><summary><span class=sev style='background:{SEV_COLOR[f['severity']]}'>{e(f['severity'])}</span> "
            f"<b>{i}. {e(f['title'])}</b> <span class=muted>· {e(f['priority'])} · effort {e(f['effort'])} · {e(f['id'])}</span></summary>"
            f"<p><b>What we found:</b> {e(f['detail'])}</p>{pages}"
            + (f"<p><b>Evidence:</b></p><ul>{ev}</ul>" if ev else "")
            + f"<p><b>Why it matters:</b> {_code(f['why'])}<br><small>Evidence strength: {e(f['basis'])} — <a href='{e(f['source'])}'>source</a></small></p>"
            f"<p><b>How to fix:</b> {_code(f['fix'])}</p><p><b>How to check it worked:</b> {_code(f['verify'])}</p></details>"
        )
    passed = "".join(f"<li>✅ {e(p['evidence'] or p['title'])} <span class=muted>({e(p['id'])})</span></li>" for p in rep["passed"])
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SEO report – {e(rep['target'])}</title>
<style>
:root{{--bg:#fff;--fg:#1b1b1f;--muted:#666;--line:#e4e4e7;--accent:#2e7d32}}
@media (prefers-color-scheme:dark){{:root{{--bg:#121214;--fg:#ececf1;--muted:#a0a0aa;--line:#2c2c31}}}}
body{{font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--fg);max-width:960px;margin:0 auto;padding:24px 16px}}
h1{{font-size:1.6rem;margin:0 0 4px}} .muted{{color:var(--muted);font-weight:normal}}
.score{{display:flex;gap:24px;align-items:center;margin:24px 0;flex-wrap:wrap}} .big{{font-size:3.5rem;font-weight:700;line-height:1}}
table{{border-collapse:collapse;width:100%}} td,th{{padding:6px 8px;border-bottom:1px solid var(--line);text-align:left}} .num{{text-align:right}} .c{{text-align:center}}
.bar{{background:var(--line);border-radius:4px;height:8px;min-width:80px}} .bar span{{display:block;height:8px;border-radius:4px;background:var(--accent)}}
details{{border:1px solid var(--line);border-radius:8px;padding:10px 14px;margin:10px 0}} summary{{cursor:pointer}}
.sev{{color:#fff;border-radius:4px;padding:1px 6px;font-size:.75rem;text-transform:uppercase;margin-right:4px}}
code{{font-size:.85em;word-break:break-all}} a{{color:inherit}}
@media print{{details{{break-inside:avoid}} details:not([open])>*:not(summary){{display:block}}}}
</style></head><body>
<h1>SEO report: {e(rep['target'])}</h1>
<div class=muted>{e(rep['command'])} · {e(rep['generated_at'])} · open-seo v{e(rep['version'])} · {len(rep['pages'])} page(s)</div>
<div class=score><div><div class=big>{s['overall']}</div><div class=muted>out of 100 · grade {s['grade']}</div></div>
<div style="flex:1;min-width:260px"><table>{cats}</table></div></div>
{'<p><b>Score capped at 69:</b> at least one critical issue can stop pages appearing in search.</p>' if s['capped_by_critical'] else ''}
<h2>Issues, highest priority first ({len(rep['findings'])})</h2>{''.join(items) or '<p>No issues found.</p>'}
<h2>What's working</h2><ul>{passed}</ul>
<p class=muted><small>Automated checks are a starting point; scores are a heuristic summary, not a Google metric.</small></p>
</body></html>"""


def to_xlsx(rep: dict, path: str) -> None:
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Font, PatternFill
        from openpyxl.utils import get_column_letter
    except ImportError as exc:
        raise MissingDependency("Excel export needs openpyxl: pip install openpyxl") from exc
    wb = Workbook()
    ws = wb.active
    ws.title = "Summary"
    s = rep["score"]
    ws.append(["SEO report", rep["target"]])
    ws.append(["Command", rep["command"]])
    ws.append(["Generated", rep["generated_at"]])
    ws.append(["Overall score", s["overall"]])
    ws.append(["Grade", s["grade"]])
    ws.append([])
    ws.append(["Area", "Score", "Grade"])
    for v in s["categories"].values():
        ws.append([v["label"], v["score"], v["grade"]])
    ws.append([])
    ws.append(["Severity", "Count"])
    for k, v in s["counts"].items():
        ws.append([k, v])
    ws["A1"].font = Font(bold=True, size=14)
    ws.column_dimensions["A"].width = 34
    ws.column_dimensions["B"].width = 60

    fs = wb.create_sheet("Findings")
    fs.append([f.title() for f in FIELDS])
    for f in rep["findings"]:
        fs.append(_row(f))
    header_fill = PatternFill("solid", fgColor="263238")
    for cell in fs[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = header_fill
    widths = [12, 10, 14, 24, 40, 50, 8, 11, 60, 60, 22, 40, 60, 60, 60]
    for i, w in enumerate(widths, 1):
        fs.column_dimensions[get_column_letter(i)].width = w
    for row in fs.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
        sev = row[1].value
        if sev in SEV_COLOR:
            row[1].fill = PatternFill("solid", fgColor=SEV_COLOR[sev].lstrip("#"))
            row[1].font = Font(color="FFFFFF", bold=True)
    fs.freeze_panes = "A2"
    fs.auto_filter.ref = fs.dimensions

    ps = wb.create_sheet("Pages")
    cols = ["final_url", "status", "indexable", "title", "meta_description", "word_count", "internal_links", "images", "ttfb_ms", "depth", "findings"]
    ps.append(cols)
    for p in rep["pages"]:
        ps.append([str(p.get(c, "")) if isinstance(p.get(c), (list, dict)) else p.get(c, "") for c in cols])
    for cell in ps[1]:
        cell.font = Font(bold=True)
    ps.column_dimensions["A"].width = 60
    ps.freeze_panes = "A2"

    pa = wb.create_sheet("Passed")
    pa.append(["ID", "Category", "Check", "Evidence"])
    for p in rep["passed"]:
        pa.append([p["id"], p["category"], p["title"], p["evidence"]])
    wb.save(path)


def to_pdf(rep: dict, path: str) -> None:
    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    except ImportError as exc:
        raise MissingDependency("PDF export needs reportlab: pip install reportlab (or export to html and print to PDF)") from exc

    def esc(t: str) -> str:
        return html.escape(str(t)).replace("`", "")

    styles = getSampleStyleSheet()
    small = ParagraphStyle("small", parent=styles["BodyText"], fontSize=8.5, leading=11)
    body = ParagraphStyle("body", parent=styles["BodyText"], fontSize=9.5, leading=12.5)
    doc = SimpleDocTemplate(path, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
                            title=f"SEO report – {rep['target']}")
    s = rep["score"]
    story = [
        Paragraph(f"SEO report: {esc(rep['target'])}", styles["Title"]),
        Paragraph(f"{esc(rep['command'])} · {esc(rep['generated_at'])} · {len(rep['pages'])} page(s)", small),
        Spacer(1, 6 * mm),
        Paragraph(f"<font size=28><b>{s['overall']}</b></font>/100 &nbsp; grade <b>{s['grade']}</b>", ParagraphStyle("score", parent=body, fontSize=12, leading=34)),
        Spacer(1, 4 * mm),
    ]
    data = [["Area", "Score", "Grade"]] + [[v["label"], str(v["score"]), v["grade"]] for v in s["categories"].values()]
    t = Table(data, colWidths=[110 * mm, 25 * mm, 25 * mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#263238")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#cccccc")), ("FONTSIZE", (0, 0), (-1, -1), 9),
    ]))
    story += [t, Spacer(1, 6 * mm), Paragraph("Issues, highest priority first", styles["Heading2"])]
    for i, f in enumerate(rep["findings"], 1):
        color = SEV_COLOR[f["severity"]]
        block = [
            Paragraph(f"<font color='{color}'><b>[{esc(f['severity'].upper())}]</b></font> <b>{i}. {esc(f['title'])}</b> "
                      f"<font size=8 color='#666666'>· {esc(f['priority'])} · effort {esc(f['effort'])} · {esc(f['id'])}</font>", body),
            Paragraph(f"<b>What we found:</b> {esc(f['detail'])}", body),
        ]
        if f["evidence"]:
            block.append(Paragraph("<b>Evidence:</b> " + "<br/>".join("• " + esc(x[:220]) for x in f["evidence"][:6]), small))
        block += [
            Paragraph(f"<b>Why it matters:</b> {esc(f['why'])} <font size=8 color='#666666'>({esc(f['basis'])}: {esc(f['source'])})</font>", body),
            Paragraph(f"<b>How to fix:</b> {esc(f['fix'])}", body),
            Paragraph(f"<b>How to check it worked:</b> {esc(f['verify'])}", body),
            Spacer(1, 4 * mm),
        ]
        story.append(KeepTogether(block))
    doc.build(story)
