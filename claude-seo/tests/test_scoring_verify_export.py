import copy
import csv
import io
import json
import os

import pytest

from seo_toolkit import export, verify
from seo_toolkit.analyze import analyze_page
from seo_toolkit.findings import Collector, grade, prioritise, score
from seo_toolkit.report import to_markdown


def test_grades():
    assert [grade(s) for s in (95, 85, 75, 65, 10)] == ["A", "B", "C", "D", "F"]


def test_score_penalties_and_cap():
    c = Collector("https://e.com/")
    c.touch("technical")
    c.touch("content")
    assert score(c.findings, c.categories)["overall"] == 100
    c.add("TECH-TITLE-LENGTH", "x")  # low
    s = score(c.findings, c.categories)
    assert s["categories"]["technical"]["score"] == 97 and s["overall"] < 100
    c.add("TECH-NOINDEX", "x")  # critical → cap
    s = score(c.findings, c.categories)
    assert s["capped_by_critical"] is False or s["overall"] == 69
    assert s["overall"] <= 69


def test_site_penalty_scales_with_reach():
    one = Collector("https://e.com/")
    one.add("TECH-OG", "x", urls=["a"])
    many = Collector("https://e.com/")
    many.add("TECH-OG", "x", urls=[str(i) for i in range(10)])
    s1 = score(one.findings, {"technical"}, total_pages=10)["categories"]["technical"]["score"]
    s2 = score(many.findings, {"technical"}, total_pages=10)["categories"]["technical"]["score"]
    assert s1 > s2


def test_priority_prefers_quick_high_impact():
    c = Collector("https://e.com/")
    c.add("CONT-THIN", "x", severity="medium")          # significant effort
    c.add("TECH-META-DESC-MISSING", "x")                 # medium, quick
    c.add("TECH-NOINDEX", "x")                           # critical, quick
    ordered = [f.id for f in prioritise(c.findings)]
    assert ordered[0] == "TECH-NOINDEX"
    assert ordered.index("TECH-META-DESC-MISSING") < ordered.index("CONT-THIN")


def test_verify_compare():
    before = {
        "target": "https://e.com/", "command": "page", "generated_at": "t0",
        "score": {"overall": 60, "grade": "D", "categories": {"technical": {"score": 50}}},
        "findings": [
            {"id": "A", "severity": "high", "urls": ["u"], "title": "A", "detail": "", "verify": ""},
            {"id": "B", "severity": "low", "urls": ["u", "v"], "title": "B", "detail": "", "verify": ""},
            {"id": "C", "severity": "low", "urls": ["u"], "title": "C", "detail": "", "verify": ""},
        ],
    }
    after = copy.deepcopy(before)
    after.update(generated_at="t1", score={"overall": 80, "grade": "B", "categories": {"technical": {"score": 75}}})
    after["findings"] = [
        {"id": "B", "severity": "low", "urls": ["u"], "title": "B", "detail": "", "verify": ""},
        {"id": "C", "severity": "low", "urls": ["u"], "title": "C", "detail": "", "verify": ""},
        {"id": "D", "severity": "medium", "urls": ["u"], "title": "D", "detail": "", "verify": ""},
    ]
    d = verify.compare(before, after)
    assert [f["id"] for f in d["fixed"]] == ["A"]
    assert [f["id"] for f in d["improved"]] == ["B"]
    assert [f["id"] for f in d["still_open"]] == ["C"]
    assert [f["id"] for f in d["new"]] == ["D"]
    assert d["delta"] == 20 and d["category_deltas"] == {"technical": 25}
    md = verify.to_markdown(d)
    assert "60 (D) → 80 (B)" in md and "Fixed (1)" in md


@pytest.fixture(scope="module")
def report(site):
    return analyze_page(site + "/", "page")


def test_markdown_report(report):
    md = to_markdown(report)
    for heading in ("## Score:", "## Fix these first", "**Why it matters:**", "**How to fix:**", "**How to check it worked:**", "## Page facts"):
        assert heading in md
    assert "Evidence strength:" in md


def test_export_html_csv_md(report, tmp_path):
    for fmt in ("html", "csv", "md"):
        p = export.export(report, fmt, str(tmp_path / f"r.{fmt}"))
        assert os.path.getsize(p) > 500
    rows = list(csv.reader(io.StringIO((tmp_path / "r.csv").read_text(encoding="utf-8"))))
    assert rows[0][:4] == ["priority", "severity", "category", "id"]
    assert len(rows) == len(report["findings"]) + 1
    assert "<details" in (tmp_path / "r.html").read_text(encoding="utf-8")


def test_export_xlsx(report, tmp_path):
    openpyxl = pytest.importorskip("openpyxl")
    p = export.export(report, "xlsx", str(tmp_path / "r.xlsx"))
    wb = openpyxl.load_workbook(p)
    assert wb.sheetnames == ["Summary", "Findings", "Pages", "Passed"]
    assert wb["Findings"].max_row == len(report["findings"]) + 1


def test_export_pdf(report, tmp_path):
    pytest.importorskip("reportlab")
    p = export.export(report, "pdf", str(tmp_path / "r.pdf"))
    with open(p, "rb") as fh:
        assert fh.read(5) == b"%PDF-"


def test_export_unknown_format(report, tmp_path):
    with pytest.raises(ValueError):
        export.export(report, "docx", str(tmp_path / "r.docx"))


def test_report_roundtrips_json(report):
    assert json.loads(json.dumps(report))["score"]["overall"] == report["score"]["overall"]
