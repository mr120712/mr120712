"""Lettura aggregata dal manager: risposte di Google simulate, nessuna rete."""

from __future__ import annotations

import json

import httpx

from app.google_ads import GoogleAdsConnector

MANAGER = "9990000001"


def _connector(handler) -> GoogleAdsConnector:
    c = GoogleAdsConnector(transport=httpx.MockTransport(handler))
    c.customer_id = MANAGER
    c.creds = {
        "developer_token": "dev",
        "client_id": "cid",
        "client_secret": "sec",
        "refresh_token": "ref",
    }
    return c


def _router(is_manager: bool, clients: list[dict], per_client: dict, seen: list):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "tok"})
        cid = request.url.path.split("/customers/")[1].split("/")[0]
        query = json.loads(request.content)["query"]
        seen.append((cid, request.headers.get("login-customer-id"), query.split(" FROM ")[-1][:15]))
        if "customer.manager" in query:
            return httpx.Response(200, json={"results": [{"customer": {"manager": is_manager}}]})
        if "FROM customer_client" in query:
            return httpx.Response(200, json={"results": [{"customerClient": c} for c in clients]})
        status, body = per_client[cid]
        return httpx.Response(status, json=body)

    return handler


def _rows(*metrics):
    return {"results": [{"metrics": m} for m in metrics]}


def test_manager_sums_clients_and_reports_breakdown():
    seen: list = []
    clients = [
        {"id": "9990000002", "descriptiveName": "Solco"},
        {"id": "1111111111", "descriptiveName": "Altro"},
        {"id": "2222222222", "descriptiveName": "Bloccato"},
    ]
    per_client = {
        "9990000002": (200, _rows(
            {"impressions": "1000", "clicks": "50", "conversions": 4, "costMicros": "20000000"},
            {"impressions": "500", "clicks": "10", "conversions": 1, "costMicros": "5000000"},
        )),
        "1111111111": (200, _rows({"impressions": "500", "clicks": "40", "conversions": 0, "costMicros": "15000000"})),
        "2222222222": (403, {"error": {"code": 403}}),
    }
    m = _connector(_router(True, clients, per_client, seen)).fetch_metrics()

    assert m.connected is True
    assert (m.impressions, m.clicks, m.conversions, m.cost_eur) == (2000, 100, 5.0, 40.0)
    assert m.ctr_pct == 5.0 and m.cpa_eur == 8.0
    by_id = {a["customer_id"]: a for a in m.accounts}
    assert by_id["9990000002"]["clicks"] == 60 and by_id["9990000002"]["cost_eur"] == 25.0
    assert by_id["2222222222"]["error"] == "HTTP 403"  # un account illeggibile non annulla gli altri
    # Le chiamate verso i clienti passano dal manager.
    assert all(login == MANAGER for cid, login, _ in seen if cid != MANAGER)


def test_manager_without_clients_says_so():
    m = _connector(_router(True, [], {}, [])).fetch_metrics()
    assert m.connected is True and m.accounts == [] and m.impressions is None
    assert "senza account cliente" in m.note


def test_non_manager_reads_own_campaigns():
    seen: list = []
    c = _connector(_router(False, [], {}, seen))
    c.customer_id = "9990000002"
    handler_rows = _rows({"impressions": "100", "clicks": "7", "conversions": 0, "costMicros": "3500000"})

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "tok"})
        q = json.loads(request.content)["query"]
        if "customer.manager" in q:
            return httpx.Response(200, json={"results": [{"customer": {"manager": False}}]})
        return httpx.Response(200, json=handler_rows)

    c._transport = httpx.MockTransport(handler)
    m = c.fetch_metrics()
    assert (m.impressions, m.clicks, m.cost_eur, m.cpa_eur) == (100, 7, 3.5, None)
    assert m.accounts is None


def test_not_approved_token_is_reported_honestly():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "tok"})
        return httpx.Response(403, json={"error": {"message": "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"}})

    m = _connector(handler).fetch_metrics()
    assert m.connected is False and "403" in m.note and m.impressions is None
