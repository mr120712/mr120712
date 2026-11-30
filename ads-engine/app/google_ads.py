"""Connettore Google Ads: LETTURA metriche via REST + APPLY sotto doppia guardia.

La lettura usa l'API Google Ads **REST** (HTTPS normale), così funziona anche
dietro un proxy che non lascia passare gRPC. Le credenziali si leggono dal file
`google-ads.yaml` (sviluppatore + OAuth), mai dal codice.

Sicurezza:
- la lettura è innocua;
- l'apply modifica l'account SOLO se (1) le credenziali sono presenti E
  (2) `GOOGLE_ADS_APPLY_ENABLED=true`. Altrimenti è un dry-run che mostra cosa
  verrebbe fatto, senza toccare nulla;
- le offerte (bid) non vengono mai applicate automaticamente.
"""

from __future__ import annotations

import os
from typing import Any

import httpx

from .config import settings
from .schemas import AccountMetrics, Proposal

_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
_ADS_HOST = "https://googleads.googleapis.com"
_REQUIRED = ("developer_token", "client_id", "client_secret", "refresh_token")


class GoogleAdsConnector:
    def __init__(self, transport: httpx.BaseTransport | None = None) -> None:
        # `transport` serve ai test (httpx.MockTransport); in produzione è None.
        self._transport = transport
        self.customer_id = (settings.google_ads_customer_id or "").replace("-", "").strip()
        self.creds: dict[str, str] = {}
        self.connect_error: str | None = None
        self._load_credentials()

    # -- credenziali --------------------------------------------------------
    def _load_credentials(self) -> None:
        if not self.customer_id:
            self.connect_error = "GOOGLE_ADS_CUSTOMER_ID non impostato."
            return
        path = settings.google_ads_yaml
        if not os.path.exists(path):
            self.connect_error = f"File credenziali '{path}' assente."
            return
        try:
            import yaml  # type: ignore

            with open(path, encoding="utf-8") as f:
                data = yaml.safe_load(f) or {}
        except Exception as exc:  # pragma: no cover - file malformato
            self.connect_error = f"Lettura '{path}' fallita: {exc}"
            return
        def _val(key: str) -> str:
            # Un campo YAML vuoto vale None: non deve diventare la stringa "None".
            raw = data.get(key)
            return "" if raw is None else str(raw).strip()

        missing = [k for k in _REQUIRED if not _val(k)]
        if missing:
            self.connect_error = f"Credenziali incomplete in '{path}': manca {', '.join(missing)}."
            return
        self.creds = {k: _val(k) for k in _REQUIRED}
        login = _val("login_customer_id").replace("-", "")
        if login:
            self.creds["login_customer_id"] = login
        self.connect_error = None

    @property
    def connected(self) -> bool:
        return bool(self.creds)

    # -- OAuth: refresh_token -> access_token (HTTPS, via proxy) ------------
    def _access_token(self, client: httpx.Client) -> str:
        resp = client.post(
            _OAUTH_TOKEN_URL,
            data={
                "client_id": self.creds["client_id"],
                "client_secret": self.creds["client_secret"],
                "refresh_token": self.creds["refresh_token"],
                "grant_type": "refresh_token",
            },
        )
        resp.raise_for_status()
        return resp.json()["access_token"]

    def _headers(self, token: str) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {token}",
            "developer-token": self.creds["developer_token"],
            "Content-Type": "application/json",
        }
        if "login_customer_id" in self.creds:
            headers["login-customer-id"] = self.creds["login_customer_id"]
        return headers

    # -- lettura metriche (REST) -------------------------------------------
    _METRICS_QUERY = (
        "SELECT metrics.impressions, metrics.clicks, metrics.conversions, "
        "metrics.cost_micros FROM campaign "
        "WHERE segments.date DURING LAST_7_DAYS AND campaign.status = 'ENABLED'"
    )
    _CLIENTS_QUERY = (
        "SELECT customer_client.id, customer_client.descriptive_name "
        "FROM customer_client "
        "WHERE customer_client.manager = FALSE AND customer_client.status = 'ENABLED'"
    )

    def _client(self) -> httpx.Client:
        return httpx.Client(timeout=20.0, transport=self._transport)

    def _search(
        self, client: httpx.Client, headers: dict[str, str], customer_id: str, query: str
    ) -> list[dict[str, Any]]:
        """Esegue una query GAQL e restituisce tutte le righe (pagine comprese)."""
        version = settings.google_ads_api_version
        url = f"{_ADS_HOST}/{version}/customers/{customer_id}/googleAds:search"
        rows: list[dict[str, Any]] = []
        page_token: str | None = None
        while True:
            body: dict[str, Any] = {"query": query}
            if page_token:
                body["pageToken"] = page_token
            resp = client.post(url, headers=headers, json=body)
            resp.raise_for_status()
            payload = resp.json()
            rows.extend(payload.get("results", []))
            page_token = payload.get("nextPageToken")
            if not page_token:
                return rows

    def _is_manager(self, client: httpx.Client, headers: dict[str, str]) -> bool:
        rows = self._search(client, headers, self.customer_id, "SELECT customer.manager FROM customer")
        return bool(rows and rows[0].get("customer", {}).get("manager"))

    @staticmethod
    def _sum_metrics(rows: list[dict[str, Any]]) -> dict[str, float]:
        totals = {"impressions": 0, "clicks": 0, "conversions": 0.0, "cost": 0.0}
        for row in rows:
            m = row.get("metrics", {})
            totals["impressions"] += int(m.get("impressions", 0) or 0)
            totals["clicks"] += int(m.get("clicks", 0) or 0)
            totals["conversions"] += float(m.get("conversions", 0) or 0)
            totals["cost"] += int(m.get("costMicros", 0) or 0) / 1_000_000
        return totals

    def fetch_metrics(self) -> AccountMetrics:
        """Metriche REALI degli ultimi 7 giorni via REST. Mai numeri inventati.

        Se l'account configurato è un manager (MCC), che non ha campagne proprie,
        somma le metriche di tutti gli account cliente attivi che gestisce e
        riporta il dettaglio per account.
        """
        if not self.connected:
            return AccountMetrics(
                connected=False,
                note=self.connect_error or "Account Google Ads non connesso.",
            )
        try:
            with self._client() as client:
                token = self._access_token(client)
                headers = self._headers(token)
                if not self._is_manager(client, headers):
                    totals = self._sum_metrics(
                        self._search(client, headers, self.customer_id, self._METRICS_QUERY)
                    )
                    return self._metrics(totals, accounts=None)

                # Manager: le chiamate verso i clienti passano dal manager.
                headers = {**headers, "login-customer-id": self.customer_id}
                clients = self._search(client, headers, self.customer_id, self._CLIENTS_QUERY)
                if not clients:
                    return AccountMetrics(
                        connected=True,
                        note="Account manager senza account cliente attivi collegati: nessuna metrica.",
                        accounts=[],
                    )
                grand = {"impressions": 0, "clicks": 0, "conversions": 0.0, "cost": 0.0}
                accounts: list[dict[str, Any]] = []
                for row in clients:
                    info = row.get("customerClient", {})
                    cid = str(info.get("id", "")).strip()
                    if not cid:
                        continue
                    entry: dict[str, Any] = {"customer_id": cid, "name": info.get("descriptiveName")}
                    try:
                        t = self._sum_metrics(self._search(client, headers, cid, self._METRICS_QUERY))
                        for k in grand:
                            grand[k] += t[k]
                        entry.update(
                            impressions=t["impressions"],
                            clicks=t["clicks"],
                            conversions=round(t["conversions"], 2),
                            cost_eur=round(t["cost"], 2),
                        )
                    except httpx.HTTPStatusError as exc:
                        # Un account illeggibile non annulla gli altri: si segnala.
                        entry["error"] = f"HTTP {exc.response.status_code}"
                    accounts.append(entry)
                return self._metrics(grand, accounts=accounts)
        except httpx.HTTPStatusError as exc:
            detail = exc.response.text[:300] if exc.response is not None else str(exc)
            return AccountMetrics(
                connected=False, note=f"Google Ads ha risposto {exc.response.status_code}: {detail}"
            )
        except Exception as exc:  # pragma: no cover - rete
            return AccountMetrics(connected=False, note=f"Lettura metriche fallita: {exc}")

    @staticmethod
    def _metrics(totals: dict[str, float], accounts: list[dict[str, Any]] | None) -> AccountMetrics:
        impressions = int(totals["impressions"])
        clicks = int(totals["clicks"])
        conversions = totals["conversions"]
        cost = totals["cost"]
        return AccountMetrics(
            connected=True,
            impressions=impressions,
            clicks=clicks,
            conversions=round(conversions, 2),
            cost_eur=round(cost, 2),
            ctr_pct=round((clicks / impressions) * 100, 2) if impressions else 0.0,
            cpa_eur=round(cost / conversions, 2) if conversions else None,
            accounts=accounts,
        )

    # -- applicazione (solo elementi approvati, doppia guardia) -------------
    def apply_approved(self, proposal: Proposal) -> dict[str, Any]:
        """Applica SOLO gli elementi approvati. Dry-run se non abilitato."""
        approved = proposal.approved or {}
        live = self.connected and settings.apply_enabled
        mode = "live" if live else "dry_run"
        reason = None
        if not live:
            reason = (
                "APPLY in dry-run: "
                + ("account non connesso. " if not self.connected else "")
                + ("GOOGLE_ADS_APPLY_ENABLED non è true." if not settings.apply_enabled else "")
            ).strip()

        results: dict[str, Any] = {"mode": mode, "reason": reason, "items": []}

        def picked(category: str, source: list[Any]) -> list[tuple[int, Any]]:
            idxs = approved.get(category, [])
            return [(i, source[i]) for i in idxs if 0 <= i < len(source)]

        token = None
        if live:
            try:
                with self._client() as client:
                    token = self._access_token(client)
            except Exception as exc:
                results["mode"] = "error"
                results["reason"] = f"Autenticazione fallita: {exc}"
                live = False

        for idx, kw in picked("keywords", proposal.keywords):
            results["items"].append(self._apply_keyword(kw, negative=False, idx=idx, live=live, token=token))
        for idx, kw in picked("negative_keywords", proposal.negative_keywords):
            results["items"].append(self._apply_keyword(kw, negative=True, idx=idx, live=live, token=token))
        for idx, ad in picked("ads", proposal.ads):
            results["items"].append(self._apply_rsa(ad, idx=idx, live=live, token=token))
        for idx, _bid in picked("bids", proposal.bids):
            # Le offerte restano consigli: nessuna mutazione automatica.
            results["items"].append(
                {
                    "category": "bids",
                    "index": idx,
                    "status": "advisory_only",
                    "detail": "Modifica di offerta da eseguire manualmente in Google Ads.",
                }
            )
        return results

    def _mutate(self, token: str, resource: str, operations: list[dict[str, Any]]) -> dict[str, Any]:
        version = settings.google_ads_api_version
        url = f"{_ADS_HOST}/{version}/customers/{self.customer_id}/{resource}:mutate"
        with self._client() as client:
            resp = client.post(url, headers=self._headers(token), json={"operations": operations})
            resp.raise_for_status()
            return resp.json()

    def _apply_keyword(
        self, kw: Any, *, negative: bool, idx: int, live: bool, token: str | None
    ) -> dict[str, Any]:
        category = "negative_keywords" if negative else "keywords"
        base = {"category": category, "index": idx, "text": kw.text}
        if not kw.ad_group_id:
            return {**base, "status": "skipped", "detail": "Manca ad_group_id."}
        if not live or token is None:
            return {**base, "status": "dry_run", "detail": "Verrebbe creata la keyword."}
        try:  # pragma: no cover - richiede account reale
            op = {
                "create": {
                    "adGroup": f"customers/{self.customer_id}/adGroups/{kw.ad_group_id}",
                    "negative": negative,
                    "keyword": {"text": kw.text, "matchType": kw.match_type.value.upper()},
                }
            }
            out = self._mutate(token, "adGroupCriteria", [op])
            name = out.get("results", [{}])[0].get("resourceName")
            return {**base, "status": "applied", "resource_name": name}
        except Exception as exc:
            return {**base, "status": "error", "detail": str(exc)[:300]}

    def _apply_rsa(self, ad: Any, *, idx: int, live: bool, token: str | None) -> dict[str, Any]:
        base = {"category": "ads", "index": idx}
        if ad.issues:
            return {**base, "status": "skipped", "detail": f"Annuncio non valido: {ad.issues}"}
        if not ad.ad_group_id:
            return {**base, "status": "skipped", "detail": "Manca ad_group_id."}
        if not live or token is None:
            return {**base, "status": "dry_run", "detail": "Verrebbe creato l'annuncio RSA."}
        try:  # pragma: no cover - richiede account reale
            op = {
                "create": {
                    "adGroup": f"customers/{self.customer_id}/adGroups/{ad.ad_group_id}",
                    "ad": {
                        "responsiveSearchAd": {
                            "headlines": [{"text": h} for h in ad.headlines],
                            "descriptions": [{"text": d} for d in ad.descriptions],
                        },
                        "finalUrls": [ad.final_url] if ad.final_url else [],
                    },
                }
            }
            out = self._mutate(token, "adGroupAds", [op])
            name = out.get("results", [{}])[0].get("resourceName")
            return {**base, "status": "applied", "resource_name": name}
        except Exception as exc:
            return {**base, "status": "error", "detail": str(exc)[:300]}


connector = GoogleAdsConnector()
