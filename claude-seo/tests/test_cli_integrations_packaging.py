import glob
import json
import os
import re
import shutil
import subprocess
import sys

import pytest

from seo_toolkit import http
from seo_toolkit.catalog import CATEGORY_LABELS, CHECKS
from seo_toolkit.integrations import dataforseo, firecrawl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEO = os.path.join(ROOT, "skills", "seo", "scripts", "seo.py")


def cli(*args, cwd=None):
    env = dict(os.environ)
    return subprocess.run([sys.executable, SEO, *args], capture_output=True, text=True, encoding="utf-8", cwd=cwd, env=env, timeout=120)


# ---------------------------------------------------------------- CLI
def test_cli_help_lists_commands():
    r = cli("--help")
    assert r.returncode == 0
    for cmd in ("audit", "page", "technical", "content", "schema", "images", "geo", "local", "ecommerce", "international", "sitemap", "verify", "export"):
        assert cmd in r.stdout


def test_cli_page_saves_json_and_markdown(site, tmp_path):
    r = cli("page", site + "/", "--out-dir", str(tmp_path), "--top", "2")
    assert r.returncode == 0, r.stderr
    assert "## Score:" in r.stdout and "JSON report saved to:" in r.stdout
    files = glob.glob(str(tmp_path / "*.json"))
    assert len(files) == 1
    data = json.load(open(files[0], encoding="utf-8"))
    assert data["command"] == "page"


def test_cli_json_and_fail_under(site):
    r = cli("technical", site + "/noindex-page", "--no-save", "--json", "--fail-under", "90")
    assert r.returncode == 2
    assert json.loads(r.stdout)["score"]["overall"] < 90


def test_cli_aliases(site):
    r = cli("intl", site + "/", "--no-save", "--json")
    assert r.returncode == 0 and json.loads(r.stdout)["command"] == "international"
    r = cli("robots", site + "/", "--no-save", "--json")
    assert r.returncode == 0 and json.loads(r.stdout)["command"] == "sitemap"


def test_cli_verify_and_export(site, tmp_path):
    cli("page", site + "/about", "--out-dir", str(tmp_path))
    first = glob.glob(str(tmp_path / "*.json"))[0]
    r = cli("verify", first, "--out-dir", str(tmp_path))
    assert r.returncode == 0 and "# Fix verification" in r.stdout and "Still open" in r.stdout
    r = cli("export", first, "--format", "html", "-o", str(tmp_path / "out.html"))
    assert r.returncode == 0 and (tmp_path / "out.html").exists()


def test_cli_html_file_offline(tmp_path):
    page = tmp_path / "p.html"
    page.write_text("<html><head><title>Offline test page title here</title></head><body><h1>Hi</h1><p>Lorem ipsum.</p></body></html>", encoding="utf-8")
    r = cli("content", "https://example.com/x", "--html-file", str(page), "--no-save", "--json")
    assert r.returncode == 0, r.stderr
    assert "CONT-PLACEHOLDER" in {f["id"] for f in json.loads(r.stdout)["findings"]}


def test_cli_checks_listing():
    r = cli("checks")
    assert r.returncode == 0 and "TECH-NOINDEX" in r.stdout


def test_cli_dataforseo_without_credentials(monkeypatch):
    env = {k: v for k, v in os.environ.items() if not k.startswith("DATAFORSEO")}
    r = subprocess.run([sys.executable, SEO, "serp", "test"], capture_output=True, text=True, env=env, timeout=60)
    assert r.returncode == 1 and "DATAFORSEO_LOGIN" in r.stderr


# ---------------------------------------------------------------- catalog
def test_every_check_is_documented():
    for cid, m in CHECKS.items():
        assert m["cat"] in CATEGORY_LABELS, cid
        assert m["sev"] in ("critical", "high", "medium", "low", "info"), cid
        assert m["effort"] in ("quick", "moderate", "significant"), cid
        assert m["source"].startswith("https://"), cid
        for key in ("title", "why", "fix", "verify", "basis"):
            assert m[key].strip(), (cid, key)


def test_every_check_used_in_code_exists():
    src = ""
    for path in glob.glob(os.path.join(ROOT, "skills", "seo", "scripts", "seo_toolkit", "**", "*.py"), recursive=True):
        src += open(path, encoding="utf-8").read()
    used = set(re.findall(r'(?:add|ok)\(\s*"([A-Z]+-[A-Z0-9-]+)"', src))
    assert used, "regex found nothing"
    assert used <= set(CHECKS), used - set(CHECKS)


# ---------------------------------------------------------------- integrations (mocked)
def test_firecrawl_scrape(monkeypatch):
    monkeypatch.setenv("FIRECRAWL_API_KEY", "fc-test")
    seen = {}

    def fake(url, method="GET", headers=None, data=None, **kw):
        seen.update(url=url, method=method, headers=headers, body=json.loads(data))
        body = {"success": True, "data": {"rawHtml": "<html><body><h1>Rendered</h1></body></html>", "metadata": {"statusCode": 200, "sourceURL": "https://e.com/", "url": "https://e.com/final"}}}
        return http.Response(url=url, final_url=url, status=200, headers={"content-type": "application/json"}, body=json.dumps(body).encode())

    monkeypatch.setattr(http, "request", fake)
    r = firecrawl.scrape("https://e.com/")
    assert seen["url"].endswith("/v2/scrape") and seen["method"] == "POST"
    assert seen["headers"]["Authorization"] == "Bearer fc-test"
    assert seen["body"]["formats"] == ["rawHtml"]
    assert r.ok and r.final_url == "https://e.com/final" and b"Rendered" in r.body and r.rendered


def test_firecrawl_missing_key(monkeypatch):
    monkeypatch.delenv("FIRECRAWL_API_KEY", raising=False)
    assert not firecrawl.available()
    assert firecrawl.scrape("https://e.com/").error


def _dfs_response(result):
    body = {"status_code": 20000, "status_message": "Ok.", "cost": 0.002, "tasks": [{"status_code": 20000, "status_message": "Ok.", "result": [result]}]}
    return http.Response(url="x", final_url="x", status=200, headers={"content-type": "application/json"}, body=json.dumps(body).encode())


def test_dataforseo_serp(monkeypatch):
    monkeypatch.setenv("DATAFORSEO_LOGIN", "user")
    monkeypatch.setenv("DATAFORSEO_PASSWORD", "pass")
    seen = {}

    def fake(url, method="GET", headers=None, data=None, **kw):
        seen.update(url=url, headers=headers, body=json.loads(data))
        return _dfs_response({"se_results_count": 1000, "items": [
            {"type": "featured_snippet"},
            {"type": "organic", "rank_group": 1, "title": "A", "url": "https://a.com/", "domain": "a.com"},
            {"type": "organic", "rank_group": 2, "title": "Mine", "url": "https://www.mine.com/x", "domain": "www.mine.com"},
        ]})

    monkeypatch.setattr(http, "request", fake)
    out = dataforseo.serp("sourdough", domain="mine.com")
    assert seen["url"].endswith("/v3/serp/google/organic/live/advanced")
    assert seen["headers"]["Authorization"].startswith("Basic ")
    assert isinstance(seen["body"], list) and seen["body"][0]["keyword"] == "sourdough"
    assert out["your_position"] == 2 and out["serp_features"] == ["featured_snippet"] and out["cost_usd"] == 0.002


def test_dataforseo_backlinks_and_onpage(monkeypatch):
    monkeypatch.setenv("DATAFORSEO_LOGIN", "user")
    monkeypatch.setenv("DATAFORSEO_PASSWORD", "pass")
    monkeypatch.setattr(http, "request", lambda url, **kw: _dfs_response(
        {"target": "e.com", "rank": 300, "backlinks": 1200, "referring_domains": 80} if "backlinks" in url else
        {"items": [{"url": "https://e.com/", "status_code": 200, "onpage_score": 88.5, "meta": {"title": "T", "content": {"plain_text_word_count": 500}},
                    "checks": {"no_image_alt": True, "is_https": True, "seo_friendly_url": True, "title_too_long": False}}]}))
    b = dataforseo.backlinks("e.com")
    assert b["referring_domains"] == 80
    o = dataforseo.onpage("https://e.com/")
    assert o["onpage_score"] == 88.5 and o["words"] == 500 and o["failed_checks"] == ["no_image_alt"]


def test_dataforseo_error(monkeypatch):
    monkeypatch.setenv("DATAFORSEO_LOGIN", "user")
    monkeypatch.setenv("DATAFORSEO_PASSWORD", "pass")
    bad = {"status_code": 40100, "status_message": "Not authorized", "tasks": []}
    monkeypatch.setattr(http, "request", lambda url, **kw: http.Response(url=url, final_url=url, status=401, body=json.dumps(bad).encode()))
    with pytest.raises(dataforseo.DataForSEOError, match="40100"):
        dataforseo.backlinks("e.com")


# ---------------------------------------------------------------- packaging
def _frontmatter(path):
    text = open(path, encoding="utf-8").read()
    assert text.startswith("---\n"), path
    return text.split("---\n", 2)[1]


def test_plugin_manifests():
    plugin = json.load(open(os.path.join(ROOT, ".claude-plugin", "plugin.json")))
    market = json.load(open(os.path.join(ROOT, ".claude-plugin", "marketplace.json")))
    assert plugin["name"] == "seo" == market["plugins"][0]["name"]
    assert not market["name"].startswith("claude-")
    assert plugin["version"] == market["plugins"][0]["version"]
    from seo_toolkit import __version__

    assert plugin["version"] == __version__


def test_skill_files_have_frontmatter():
    skills = glob.glob(os.path.join(ROOT, "skills", "*", "SKILL.md"))
    assert len(skills) >= 13
    for path in skills:
        fm = _frontmatter(path)
        assert "description:" in fm, path
    main = _frontmatter(os.path.join(ROOT, "skills", "seo", "SKILL.md"))
    assert "name: seo" in main and "argument-hint:" in main


def test_referenced_guides_exist():
    text = open(os.path.join(ROOT, "skills", "seo", "SKILL.md"), encoding="utf-8").read()
    for name in set(re.findall(r"([a-z-]+\.md)", text)):
        assert os.path.exists(os.path.join(ROOT, "skills", "seo", "references", name)), name


@pytest.mark.skipif(os.name == "nt" or not shutil.which("bash"), reason="bash installer")
def test_install_and_uninstall_sh(tmp_path):
    env = dict(os.environ, HOME=str(tmp_path))
    env.pop("CLAUDE_CONFIG_DIR", None)
    r = subprocess.run(["bash", os.path.join(ROOT, "install.sh")], capture_output=True, text=True, env=env, timeout=120)
    assert r.returncode == 0, r.stderr
    dest = tmp_path / ".claude" / "skills" / "seo"
    assert (dest / "SKILL.md").exists() and (dest / ".open-seo").exists()
    r = subprocess.run([sys.executable, str(dest / "scripts" / "seo.py"), "--version"], capture_output=True, text=True)
    assert "open-seo" in r.stdout
    r = subprocess.run(["bash", os.path.join(ROOT, "uninstall.sh")], capture_output=True, text=True, env=env, timeout=60)
    assert r.returncode == 0 and not dest.exists()


@pytest.mark.skipif(os.name == "nt" or not shutil.which("bash"), reason="bash installer")
def test_installer_refuses_to_clobber(tmp_path):
    env = dict(os.environ, HOME=str(tmp_path))
    env.pop("CLAUDE_CONFIG_DIR", None)
    other = tmp_path / ".claude" / "skills" / "seo"
    other.mkdir(parents=True)
    (other / "mine.txt").write_text("keep me")
    r = subprocess.run(["bash", os.path.join(ROOT, "install.sh")], capture_output=True, text=True, env=env, timeout=60)
    assert r.returncode != 0 and (other / "mine.txt").exists()
    r = subprocess.run(["bash", os.path.join(ROOT, "uninstall.sh")], capture_output=True, text=True, env=env, timeout=60)
    assert (other / "mine.txt").exists()


@pytest.mark.skipif(not shutil.which("pwsh") and not shutil.which("powershell"), reason="PowerShell not available")
def test_install_and_uninstall_ps1(tmp_path):
    shell = shutil.which("pwsh") or shutil.which("powershell")
    env = dict(os.environ, CLAUDE_CONFIG_DIR=str(tmp_path / "claude"))
    r = subprocess.run([shell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(ROOT, "install.ps1")], capture_output=True, text=True, env=env, timeout=120)
    assert r.returncode == 0, r.stdout + r.stderr
    dest = tmp_path / "claude" / "skills" / "seo"
    assert (dest / "SKILL.md").exists() and (dest / ".open-seo").exists()
    r = subprocess.run([shell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(ROOT, "uninstall.ps1")], capture_output=True, text=True, env=env, timeout=60)
    assert r.returncode == 0 and not dest.exists(), r.stdout + r.stderr


def test_checks_doc_is_up_to_date():
    sys.path.insert(0, os.path.join(ROOT, "tools"))
    import generate_docs

    with open(os.path.join(ROOT, "docs", "CHECKS.md"), encoding="utf-8") as fh:
        assert fh.read() == generate_docs.checks_markdown(), "run python3 tools/generate_docs.py"
