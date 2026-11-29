# @polsia:user-owned — the ai.solcomusic.online service (top-level app.py) routes Claude through the
# Claude Bridge when CLAUDE_BRIDGE_URL / CLAUDE_BRIDGE_KEY are set. The bridge is faked here.
import importlib.util
import io
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

SITE = Path(__file__).resolve().parent.parent / "app.py"


@pytest.fixture
def site(monkeypatch):
    spec = importlib.util.spec_from_file_location("solco_ai_site", SITE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setenv("VERCEL_ENV", "production")
    monkeypatch.setenv("SOLCO_AI_BRIDGE_SECRET", "s3cret")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("SOLCO_AI_ALLOWED_MODELS", raising=False)
    monkeypatch.delenv("CLAUDE_BRIDGE_MODELS", raising=False)
    return module


def fake_urlopen(calls, reply):
    def urlopen(request, timeout):
        calls.append({
            "url": request.full_url,
            "headers": {k.lower(): v for k, v in request.header_items()},
            "body": json.loads(request.data) if request.data else None,
            "timeout": timeout,
        })
        return io.BytesIO(json.dumps(reply).encode())
    return urlopen


def test_without_bridge_claude_needs_a_key(site):
    assert site.claude_bridge() is None
    provider, status, models, reason = site.provider_status("anthropic")
    assert (provider, status, models) == ("anthropic", "missing_key", {})
    assert "chiave" in reason


def test_bridge_url_must_be_https(site, monkeypatch):
    monkeypatch.setenv("CLAUDE_BRIDGE_URL", "http://bridge.example")
    monkeypatch.setenv("CLAUDE_BRIDGE_KEY", "k")
    assert site.claude_bridge() is None


def test_catalog_is_fixed_and_filtered(site, monkeypatch):
    monkeypatch.setenv("CLAUDE_BRIDGE_URL", "https://bridge.example/")
    monkeypatch.setenv("CLAUDE_BRIDGE_KEY", "k")
    assert set(site.catalog("anthropic")) == {"claude-sonnet-5-5", "claude-haiku-5-5"}
    monkeypatch.setenv("CLAUDE_BRIDGE_MODELS", "claude-haiku-5-5, claude-opus-5-5")
    # Opus is outside the allowed models even through the bridge.
    assert set(site.catalog("anthropic")) == {"claude-haiku-5-5"}


def test_analyze_goes_through_the_bridge(site, monkeypatch):
    monkeypatch.setenv("CLAUDE_BRIDGE_URL", "https://bridge.example/")
    monkeypatch.setenv("CLAUDE_BRIDGE_KEY", "bridge-key")
    calls = []
    monkeypatch.setattr(
        site,
        "urlopen",
        fake_urlopen(calls, {"content": [{"type": "text", "text": "Metadati ok."}]}),
    )
    client = TestClient(site.app)
    res = client.post(
        "/api/analyze",
        json={"model": "anthropic/claude-haiku-5-5", "prompt": "Controlla questo album"},
        headers={"authorization": "Bearer s3cret"},
    )
    assert res.status_code == 200, res.text
    assert res.json() == {"model": "anthropic/claude-haiku-5-5", "answer": "Metadati ok."}
    (call,) = calls
    assert call["url"] == "https://bridge.example/v1/messages"
    assert call["headers"]["x-api-key"] == "bridge-key"
    assert call["timeout"] == site.BRIDGE_TIMEOUT_SECONDS
    assert call["body"]["model"] == "claude-haiku-5-5"


def test_bridge_rejecting_the_key_is_reported(site, monkeypatch):
    from urllib.error import HTTPError

    monkeypatch.setenv("CLAUDE_BRIDGE_URL", "https://bridge.example")
    monkeypatch.setenv("CLAUDE_BRIDGE_KEY", "wrong")

    def refuse(request, timeout):
        raise HTTPError(request.full_url, 401, "Unauthorized", {}, None)

    monkeypatch.setattr(site, "urlopen", refuse)
    with pytest.raises(site.HTTPException) as info:
        site.request_provider("anthropic", "/messages", {"model": "claude-haiku-5-5"})
    assert info.value.status_code == 503
    assert "Claude Bridge" in info.value.detail


def test_analyze_still_needs_the_shared_secret(site, monkeypatch):
    monkeypatch.setenv("CLAUDE_BRIDGE_URL", "https://bridge.example")
    monkeypatch.setenv("CLAUDE_BRIDGE_KEY", "k")
    client = TestClient(site.app)
    res = client.post(
        "/api/analyze",
        json={"model": "anthropic/claude-haiku-5-5", "prompt": "x"},
    )
    assert res.status_code == 403


def test_models_endpoint_says_why_claude_is_unavailable(site, monkeypatch):
    from urllib.error import HTTPError

    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-wrong")

    def refuse(request, timeout):
        raise HTTPError(request.full_url, 401, "Unauthorized", {}, None)

    monkeypatch.setattr(site, "urlopen", refuse)
    body = TestClient(site.app).get("/api/models").json()
    assert body["providers"]["anthropic"] == "unavailable"
    assert "HTTP 401" in body["reasons"]["anthropic"]
    assert "sk-ant-wrong" not in json.dumps(body)


def test_models_endpoint_with_a_working_key(site, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-ok")
    calls = []
    page = {
        "data": [
            {"id": "claude-opus-5-5", "display_name": "Claude Opus 5.5"},
            {"id": "claude-haiku-5-5", "display_name": "Claude Haiku 5.5"},
        ],
        "has_more": False,
    }
    monkeypatch.setattr(site, "urlopen", fake_urlopen(calls, page))
    body = TestClient(site.app).get("/api/models").json()
    assert body["providers"]["anthropic"] == "ready"
    assert [m["id"] for m in body["models"]] == ["anthropic/claude-haiku-5-5"]
    assert calls[0]["headers"]["x-api-key"] == "sk-ant-ok"
    assert calls[0]["url"].startswith("https://api.anthropic.com/v1/models")


def test_key_shape_never_contains_the_key(site):
    secret = "sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    shape = site.key_shape(secret)
    assert "chiave API standard" in shape
    assert f"{len(secret)} caratteri" in shape
    assert "ABCDEF" not in shape
    assert "virgolette" in site.key_shape('"sk-ant-api03-x"')
    assert "incollato" in site.key_shape("ANTHROPIC_API_KEY=sk-ant-api03-x")
    assert "token OAuth" in site.key_shape("sk-ant-oat01-x")
    assert "Admin" in site.key_shape("sk-ant-admin01-x")


def test_rejected_key_reason_shows_only_the_shape(site, monkeypatch):
    from urllib.error import HTTPError

    secret = "sk-ant-oat01-SECRETVALUE"
    monkeypatch.setenv("ANTHROPIC_API_KEY", secret)

    def refuse(request, timeout):
        body = io.BytesIO(b'{"error":{"message":"invalid x-api-key"}}')
        raise HTTPError(request.full_url, 401, "Unauthorized", {}, body)

    monkeypatch.setattr(site, "urlopen", refuse)
    body = TestClient(site.app).get("/api/models").json()
    reason = body["reasons"]["anthropic"]
    assert "HTTP 401" in reason and "token OAuth" in reason
    assert "SECRETVALUE" not in json.dumps(body)
