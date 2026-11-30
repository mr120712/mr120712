"""Test della logica pura: niente rete, niente LLM, niente account reale."""

from __future__ import annotations

from app.agents import _build_proposal, validate_rsa
from app.google_ads import GoogleAdsConnector
from app.proposals import list_all, load, save
from app.schemas import (
    AccountMetrics,
    AgentReport,
    KeywordItem,
    MatchType,
    Proposal,
    ProposalStatus,
    RsaAd,
)


def _metrics_disconnected() -> AccountMetrics:
    return AccountMetrics(connected=False, note="test")


# --- metriche oneste -------------------------------------------------------
def test_metrics_not_connected_has_no_fake_numbers():
    m = _metrics_disconnected()
    assert m.connected is False
    assert m.impressions is None and m.clicks is None and m.cpa_eur is None


# --- validazione RSA -------------------------------------------------------
def test_validate_rsa_flags_too_long_and_too_few():
    ad = RsaAd(
        headlines=["x" * 31, "ok titolo"],  # 1 troppo lungo, solo 2 titoli
        descriptions=["y" * 91],  # troppo lunga, solo 1
    )
    validate_rsa(ad)
    assert any("oltre 30" in i for i in ad.issues)
    assert any("oltre 90" in i for i in ad.issues)
    assert any("almeno 3 titoli" in i for i in ad.issues)
    assert any("almeno 2 descrizioni" in i for i in ad.issues)


def test_validate_rsa_clean_ad_has_no_issues():
    ad = RsaAd(
        headlines=["Solco Musica", "Ascolta ora", "Streaming legale", "Scopri i brani"],
        descriptions=["Musica originale su Solco.", "Ascolta e scarica in licenza."],
    )
    validate_rsa(ad)
    assert ad.issues == []


# --- costruzione proposta dallo swarm --------------------------------------
def test_build_proposal_maps_and_dedupes():
    reports = [
        AgentReport(
            agent="keyword_miner",
            ok=True,
            raw={
                "keywords": [
                    {"text": "musica solco", "match_type": "exact", "rationale": "brand"},
                    {"text": "Musica Solco", "match_type": "exact"},  # duplicato (case)
                ]
            },
        ),
        AgentReport(
            agent="competitor_analyst",
            ok=True,
            raw={
                "notes": ["gap sui competitor"],
                "keywords": [{"text": "streaming indie", "match_type": "phrase"}],
            },
        ),
        AgentReport(
            agent="negative_guardian",
            ok=True,
            raw={"negative_keywords": [{"text": "gratis pirata", "match_type": "phrase"}]},
        ),
        AgentReport(
            agent="copywriter_rsa",
            ok=True,
            raw={"ads": [{"headlines": ["x" * 40], "descriptions": ["ok"]}]},
        ),
        AgentReport(agent="strategist", ok=True, raw={"notes": ["punta al ROAS"]}),
        AgentReport(agent="bid_quant", ok=False, error="LLM non configurato"),
    ]
    p = _build_proposal("solcomusic.online", _metrics_disconnected(), reports)

    # dedup: 2 keyword uniche (brand + indie), non 3
    assert len(p.keywords) == 2
    assert {k.text.lower() for k in p.keywords} == {"musica solco", "streaming indie"}
    assert p.keywords[0].match_type == MatchType.EXACT
    assert len(p.negative_keywords) == 1
    # l'annuncio con titolo troppo lungo è conservato ma marcato non valido
    assert len(p.ads) == 1 and p.ads[0].issues
    # le note raccolgono strategist + competitor
    assert any("strategist" in n for n in p.strategy_notes)
    assert any("competitor_analyst" in n for n in p.strategy_notes)
    # un report fallito non rompe nulla
    assert p.bids == []
    assert p.status == ProposalStatus.PENDING


# --- persistenza -----------------------------------------------------------
def test_proposal_roundtrip():
    p = Proposal(
        id="test-roundtrip-aaa",
        target_domain="solcomusic.online",
        metrics=_metrics_disconnected(),
        keywords=[KeywordItem(text="musica solco", match_type=MatchType.EXACT)],
    )
    save(p)
    loaded = load("test-roundtrip-aaa")
    assert loaded is not None
    assert loaded.keywords[0].text == "musica solco"
    assert any(row["id"] == "test-roundtrip-aaa" for row in list_all())


# --- apply: doppia guardia -------------------------------------------------
def test_apply_is_dry_run_when_not_enabled():
    p = Proposal(
        id="test-apply-bbb",
        target_domain="solcomusic.online",
        metrics=_metrics_disconnected(),
        keywords=[
            KeywordItem(text="con gruppo", match_type=MatchType.PHRASE, ad_group_id="999"),
            KeywordItem(text="senza gruppo", match_type=MatchType.PHRASE),  # no ad_group
        ],
        approved={"keywords": [0, 1], "negative_keywords": [], "ads": [], "bids": []},
    )
    # Connettore non connesso (nessuna credenziale nei test) => dry-run comunque.
    conn = GoogleAdsConnector()
    result = conn.apply_approved(p)
    assert result["mode"] == "dry_run"
    statuses = {(i["index"]): i["status"] for i in result["items"]}
    assert statuses[0] == "dry_run"  # ha ad_group_id
    assert statuses[1] == "skipped"  # manca ad_group_id
    # Nessun elemento può risultare "applied" in dry-run.
    assert all(i["status"] != "applied" for i in result["items"])


def test_apply_bids_are_advisory_only():
    from app.schemas import BidRecommendation

    p = Proposal(
        id="test-apply-ccc",
        target_domain="solcomusic.online",
        metrics=_metrics_disconnected(),
        bids=[BidRecommendation(scope="account", recommended=2.5)],
        approved={"keywords": [], "negative_keywords": [], "ads": [], "bids": [0]},
    )
    result = GoogleAdsConnector().apply_approved(p)
    bid_items = [i for i in result["items"] if i["category"] == "bids"]
    assert bid_items and bid_items[0]["status"] == "advisory_only"


def test_yaml_with_empty_fields_is_not_connected(tmp_path, monkeypatch):
    import dataclasses

    from app import google_ads

    yaml_file = tmp_path / "google-ads.yaml"
    yaml_file.write_text("developer_token: abc\nclient_id:\nclient_secret:\nrefresh_token:\n")
    fake = dataclasses.replace(
        google_ads.settings, google_ads_yaml=str(yaml_file), google_ads_customer_id="1234567890"
    )
    monkeypatch.setattr(google_ads, "settings", fake)
    conn = google_ads.GoogleAdsConnector()
    assert conn.connected is False
    assert "client_id" in (conn.connect_error or "")


def test_agent_retries_once_on_malformed_json(monkeypatch):
    import asyncio
    import json as _json

    from app import agents

    calls = {"n": 0}

    async def flaky(system, prompt):
        calls["n"] += 1
        if calls["n"] == 1:
            raise _json.JSONDecodeError("Expecting ',' delimiter", "{", 1)
        return {"notes": ["ok"]}

    monkeypatch.setattr(agents, "generate_json", flaky)
    report = asyncio.run(agents.Agent("site_analyst", "x").run("ctx"))
    assert report.ok and calls["n"] == 2

    async def always_bad(system, prompt):
        raise _json.JSONDecodeError("bad", "{", 1)

    monkeypatch.setattr(agents, "generate_json", always_bad)
    report = asyncio.run(agents.Agent("site_analyst", "x").run("ctx"))
    assert report.ok is False and "bad" in report.error


def test_forbidden_claims_block_ads_and_drop_keywords():
    from app.agents import validate_rsa

    ad = RsaAd(
        headlines=["Solco Musica Online", "Piano Free: 40 Brani al Mese", "Ascolto Illimitato"],
        descriptions=["Prova Premium 10 giorni. Senza vincoli.", "Musica indipendente su Solco."],
    )
    validate_rsa(ad)
    joined = " ".join(ad.issues)
    assert "brani al mese" in joined and "illimitat" in joined and "senza vincoli" in joined

    reports = [AgentReport(agent="keyword_miner", raw={"keywords": [
        {"text": "streaming musica prova gratuita senza carta"},
        {"text": "musica indipendente italiana"},
    ]})]
    p = _build_proposal("solcomusic.online", _metrics_disconnected(), reports)
    assert [k.text for k in p.keywords] == ["musica indipendente italiana"]
    assert any("senza carta" in n for n in p.strategy_notes)
