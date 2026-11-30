"""Scelta del fornitore Gemini (AI Studio o Vertex AI) senza chiamate di rete."""

from __future__ import annotations

import dataclasses
import sys
import types

import pytest

from app import llm


@pytest.fixture
def fake_genai(monkeypatch):
    made = []

    class FakeClient:
        def __init__(self, **kwargs):
            made.append(kwargs)

    google_mod = sys.modules.get("google") or types.ModuleType("google")
    genai_mod = types.ModuleType("google.genai")
    genai_mod.Client = FakeClient
    monkeypatch.setitem(sys.modules, "google.genai", genai_mod)
    monkeypatch.setattr(google_mod, "genai", genai_mod, raising=False)
    monkeypatch.setattr(llm, "_client", None)
    return made


def _settings(monkeypatch, **kw):
    monkeypatch.setattr(llm, "settings", dataclasses.replace(llm.settings, **kw))


def test_aistudio_uses_api_key(monkeypatch, fake_genai):
    _settings(monkeypatch, llm_provider="aistudio", gemini_api_key="k")
    llm._get_client()
    assert fake_genai == [{"api_key": "k"}]


def test_vertex_uses_project_and_oauth(monkeypatch, fake_genai, tmp_path):
    y = tmp_path / "google-ads.yaml"
    y.write_text("client_id: cid\nclient_secret: sec\nrefresh_token: ref\ndeveloper_token: d\n")
    _settings(monkeypatch, llm_provider="vertex", vertex_project="future-depth-516212-r2",
              vertex_location="global", gemini_api_key=None, google_ads_yaml=str(y))
    llm._get_client()
    kw = fake_genai[0]
    assert kw["vertexai"] is True and kw["project"] == "future-depth-516212-r2"
    assert kw["location"] == "global"
    creds = kw["credentials"]
    assert creds.refresh_token == "ref" and creds.client_id == "cid"
    assert "https://www.googleapis.com/auth/cloud-platform" in creds.scopes


def test_vertex_without_project_is_not_configured(monkeypatch, fake_genai):
    _settings(monkeypatch, llm_provider="vertex", vertex_project=None, gemini_api_key=None)
    with pytest.raises(llm.LlmNotConfigured, match="VERTEX_PROJECT"):
        llm._get_client()


def test_vertex_with_incomplete_oauth(monkeypatch, fake_genai, tmp_path):
    y = tmp_path / "google-ads.yaml"
    y.write_text("client_id: cid\nclient_secret:\nrefresh_token:\n")
    _settings(monkeypatch, llm_provider="vertex", vertex_project="p", google_ads_yaml=str(y))
    with pytest.raises(llm.LlmNotConfigured, match="client_secret"):
        llm._get_client()
