"""Fonte dati "Foglio Google": lettura, metriche, coda delle modifiche approvate."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import httpx

from app.agents import _build_proposal, account_context
from app.google_ads import GoogleAdsConnector
from app.schemas import (
    AccountMetrics,
    AgentReport,
    KeywordItem,
    MatchType,
    NegativeKeywordItem,
    Proposal,
    RsaAd,
)
from app.sheets import APPROVED_HEADER, SheetSource, spreadsheet_id

SHEET = "1AbCdEfGhIjKlMnOp"
STRUCTURE = [
    {"account_id": "9990000002", "campagna": "Solco – Search – IT", "gruppo": "Brand"},
    {"account_id": "9990000002", "campagna": "Solco – Search – IT", "gruppo": "Indie"},
]


def _source(handler) -> SheetSource:
    c = GoogleAdsConnector(transport=httpx.MockTransport(handler))
    c.creds = {"developer_token": "d", "client_id": "c", "client_secret": "s", "refresh_token": "r"}
    return SheetSource(c, sheet=SHEET)


def test_spreadsheet_id_accepts_url_or_id():
    url = f"https://docs.google.com/spreadsheets/d/{SHEET}/edit#gid=0"
    assert spreadsheet_id(url) == SHEET
    assert spreadsheet_id(SHEET) == SHEET
    assert spreadsheet_id("") is None


def test_snapshot_and_metrics_from_sheet():
    tabs = {
        "meta": [["chiave", "valore"], ["aggiornato", datetime.now(timezone.utc).isoformat()]],
        "accounts": [["account_id", "nome", "valuta", "impressioni", "clic", "conversioni", "costo"],
                     ["9990000002", "Solco", "EUR", "1000", "50", "5", "40"],
                     ["9990000003", "Altro", "EUR", "1000", "50", "0", "10"]],
        "ad_groups": [["account_id", "campagna", "stato_campagna", "gruppo", "stato_gruppo"]],
    }

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "t"})
        assert req.headers["authorization"] == "Bearer t"
        tab = req.url.path.rsplit("/values/", 1)[1]
        if tab in tabs:
            return httpx.Response(200, json={"values": tabs[tab]})
        return httpx.Response(400, text="Unable to parse range: " + tab)

    snap = _source(handler).snapshot()
    assert snap["keywords"] == [] and snap["search_terms"] == []  # schede non ancora create
    m = SheetSource.metrics_from(snap)
    assert m.connected and (m.impressions, m.clicks, m.conversions, m.cost_eur) == (2000, 100, 5.0, 50.0)
    assert m.cpa_eur == 10.0 and len(m.accounts) == 2
    assert "ATTENZIONE" not in m.note


def test_stale_or_empty_sheet_is_reported():
    old = (datetime.now(timezone.utc) - timedelta(days=3)).isoformat()
    m = SheetSource.metrics_from({
        "meta": [{"chiave": "aggiornato", "valore": old}],
        "accounts": [{"account_id": "1", "impressioni": "1", "clic": "0", "conversioni": "0", "costo": "0"}],
    })
    assert "ATTENZIONE: dati vecchi" in m.note
    empty = SheetSource.metrics_from({"meta": [], "accounts": []})
    assert empty.connected is False and "solco-export" in empty.note


def _proposal() -> Proposal:
    return Proposal(
        id="p1",
        target_domain="solcomusic.online",
        metrics=AccountMetrics(connected=True),
        keywords=[
            KeywordItem(text="solco music", match_type=MatchType.EXACT,
                        account_id="9990000002", campaign="Solco – Search – IT", ad_group="Brand"),
            KeywordItem(text="senza destinazione"),
        ],
        negative_keywords=[NegativeKeywordItem(text="torrent", account_id="999-000-0002",
                                               campaign="Solco – Search – IT")],
        ads=[RsaAd(headlines=["A", "B", "C"], descriptions=["D1", "D2"],
                   final_url="https://www.solcomusic.online/", account_id="9990000002",
                   campaign="Solco – Search – IT", ad_group="Brand")],
        approved={"keywords": [0, 1], "negative_keywords": [0], "ads": [0], "bids": []},
    )


def test_approved_rows_only_with_complete_destination():
    rows, items = SheetSource.approved_rows(_proposal())
    tipi = [r[APPROVED_HEADER.index("tipo")] for r in rows]
    assert tipi == ["keyword", "negativa", "annuncio"]
    kw = dict(zip(APPROVED_HEADER, rows[0]))
    assert kw["testo"] == "solco music" and kw["corrispondenza"] == "exact" and kw["stato"] == "DA_APPLICARE"
    neg = dict(zip(APPROVED_HEADER, rows[1]))
    assert neg["account_id"] == "9990000002" and neg["gruppo"] == ""
    ad = dict(zip(APPROVED_HEADER, rows[2]))
    assert ad["titoli"] == "A | B | C" and ad["url"] == "https://www.solcomusic.online/"
    skipped = [i for i in items if i["status"] == "skipped"]
    assert len(skipped) == 1 and "account_id" in skipped[0]["detail"]


def test_queue_creates_tab_with_header_then_appends():
    calls = []

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "t"})
        calls.append((req.method, req.url.path, json.loads(req.content) if req.content else None))
        if req.method == "GET":
            return httpx.Response(400, text="Unable to parse range: approvate")
        return httpx.Response(200, json={})

    result = _source(handler).queue_approved(_proposal())
    assert result["mode"] == "sheet_queue"
    batch = [c for c in calls if c[1].endswith(":batchUpdate")]
    assert batch and batch[0][2]["requests"][0]["addSheet"]["properties"]["title"] == "approvate"
    append = [c for c in calls if c[1].endswith(":append")][0]
    assert append[2]["values"][0] == APPROVED_HEADER and len(append[2]["values"]) == 4


def test_invented_destinations_are_dropped():
    reports = [AgentReport(agent="keyword_miner", raw={"keywords": [
        {"text": "vera", "account_id": "9990000002", "campaign": "Solco – Search – IT", "ad_group": "Indie"},
        {"text": "inventata", "account_id": "9990000002", "campaign": "Solco – Search – IT", "ad_group": "Non esiste"},
    ]})]
    p = _build_proposal("solcomusic.online", AccountMetrics(connected=True), reports, structure=STRUCTURE)
    by_text = {k.text: k for k in p.keywords}
    assert by_text["vera"].ad_group == "Indie"
    assert by_text["inventata"].ad_group is None and by_text["inventata"].campaign is None


def test_account_context_lists_structure_and_terms():
    ctx = account_context({
        "ad_groups": STRUCTURE,
        "search_terms": [{"termine": "solco app", "campagna": "Solco – Search – IT", "impressioni": "10",
                          "clic": "2", "conversioni": "0", "costo": "1"}],
    })
    assert "Struttura account" in ctx and "Brand" in ctx and "solco app" in ctx
    assert account_context(None) == ""
