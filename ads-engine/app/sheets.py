"""Fonte dati alternativa all'API: il Foglio Google scritto dallo script Google Ads.

`google-ads-scripts/solco-export.js` (in Google Ads) scrive le schede
accounts / ad_groups / keywords / search_terms / meta. Qui le leggiamo con
l'API Google Sheets (HTTPS, stessa autorizzazione OAuth, scope `spreadsheets`)
e scriviamo nella scheda "approvate" le modifiche approvate, che
`solco-apply.js` applica dentro Google Ads.

Nessuna approvazione Google Ads API necessaria: serve solo l'API Sheets.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote

import httpx

from .config import settings
from .schemas import AccountMetrics, Proposal

_SHEETS = "https://sheets.googleapis.com/v4/spreadsheets"
APPROVED_TAB = "approvate"
APPROVED_HEADER = [
    "proposal_id", "tipo", "account_id", "campagna", "gruppo", "testo",
    "corrispondenza", "titoli", "descrizioni", "url", "stato", "esito", "aggiornato",
]
# Oltre questa età i dati del Foglio vengono segnalati come vecchi.
STALE_AFTER_HOURS = 48


def spreadsheet_id(value: str | None) -> str | None:
    """Accetta l'ID o l'URL completo del Foglio."""
    if not value:
        return None
    m = re.search(r"/spreadsheets/d/([A-Za-z0-9_-]+)", value)
    return m.group(1) if m else value.strip() or None


def _num(v: Any) -> float:
    try:
        return float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        return 0.0


class SheetSource:
    """Legge e scrive il Foglio usando l'OAuth del connettore Google Ads."""

    def __init__(self, connector: Any, sheet: str | None = None) -> None:
        self.connector = connector
        self.sheet_id = spreadsheet_id(sheet or settings.google_ads_sheet_id)

    @property
    def configured(self) -> bool:
        return bool(self.sheet_id) and self.connector.connected

    def _client(self) -> httpx.Client:
        return self.connector._client()

    def _auth(self, client: httpx.Client) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.connector._access_token(client)}"}

    def _raw(self, client: httpx.Client, headers: dict[str, str], tab: str) -> list[list[Any]] | None:
        """Valori grezzi della scheda; None se la scheda non esiste."""
        url = f"{_SHEETS}/{self.sheet_id}/values/{quote(tab)}"
        resp = client.get(url, headers=headers)
        if resp.status_code == 400 and "Unable to parse range" in resp.text:
            return None
        resp.raise_for_status()
        return resp.json().get("values", [])

    def read_tab(self, client: httpx.Client, headers: dict[str, str], tab: str) -> list[dict[str, Any]]:
        values = self._raw(client, headers, tab)
        if not values:
            return []
        header = [str(h).strip() for h in values[0]]
        return [
            {h: (row[i] if i < len(row) else "") for i, h in enumerate(header)}
            for row in values[1:]
        ]

    # -- lettura ------------------------------------------------------------
    def snapshot(self) -> dict[str, Any]:
        """Tutte le schede utili agli agenti, in un'unica sessione HTTP."""
        with self._client() as client:
            headers = self._auth(client)
            return {
                tab: self.read_tab(client, headers, tab)
                for tab in ("meta", "accounts", "ad_groups", "keywords", "search_terms")
            }

    @staticmethod
    def metrics_from(snapshot: dict[str, Any]) -> AccountMetrics:
        meta = {r.get("chiave"): r.get("valore") for r in snapshot.get("meta", [])}
        rows = snapshot.get("accounts", [])
        if not rows:
            return AccountMetrics(
                connected=False,
                note="Il Foglio non contiene ancora dati: esegui lo script solco-export in Google Ads.",
            )
        totals = {"impressions": 0.0, "clicks": 0.0, "conversions": 0.0, "cost": 0.0}
        accounts = []
        for r in rows:
            t = {
                "impressions": _num(r.get("impressioni")),
                "clicks": _num(r.get("clic")),
                "conversions": _num(r.get("conversioni")),
                "cost": _num(r.get("costo")),
            }
            for k in totals:
                totals[k] += t[k]
            accounts.append({
                "customer_id": str(r.get("account_id", "")),
                "name": r.get("nome"),
                "impressions": int(t["impressions"]),
                "clicks": int(t["clicks"]),
                "conversions": round(t["conversions"], 2),
                "cost_eur": round(t["cost"], 2),
            })
        imp, clk, conv, cost = (
            int(totals["impressions"]), int(totals["clicks"]), totals["conversions"], totals["cost"]
        )
        note = f"Dati dal Foglio (script Google Ads), aggiornati: {meta.get('aggiornato', 'n/d')}."
        updated = meta.get("aggiornato")
        if updated:
            try:
                age = datetime.now(timezone.utc) - datetime.fromisoformat(str(updated).replace("Z", "+00:00"))
                if age.total_seconds() > STALE_AFTER_HOURS * 3600:
                    note += f" ATTENZIONE: dati vecchi di {int(age.total_seconds() // 3600)} ore."
            except ValueError:
                pass
        return AccountMetrics(
            connected=True,
            note=note,
            impressions=imp,
            clicks=clk,
            conversions=round(conv, 2),
            cost_eur=round(cost, 2),
            ctr_pct=round(clk / imp * 100, 2) if imp else 0.0,
            cpa_eur=round(cost / conv, 2) if conv else None,
            accounts=accounts,
        )

    # -- scrittura delle modifiche approvate --------------------------------
    @staticmethod
    def approved_rows(proposal: Proposal) -> tuple[list[list[str]], list[dict[str, Any]]]:
        """Righe per la scheda "approvate" + l'esito per ciascun elemento."""
        approved = proposal.approved or {}
        now = datetime.now(timezone.utc).isoformat()
        rows: list[list[str]] = []
        items: list[dict[str, Any]] = []

        def add(category: str, idx: int, tipo: str, item: Any, **extra: str) -> None:
            missing = [f for f in ("account_id", "campaign") if not getattr(item, f, None)]
            if tipo != "negativa" and not getattr(item, "ad_group", None):
                missing.append("ad_group")
            base = {"category": category, "index": idx}
            if tipo in ("keyword", "negativa"):
                base["text"] = item.text
            if missing:
                items.append({**base, "status": "skipped",
                              "detail": f"Destinazione incompleta, manca: {', '.join(missing)}."})
                return
            record = {
                "proposal_id": proposal.id, "tipo": tipo,
                "account_id": str(item.account_id).replace("-", ""),
                "campagna": item.campaign, "gruppo": getattr(item, "ad_group", None) or "",
                "testo": "", "corrispondenza": "", "titoli": "", "descrizioni": "", "url": "",
                "stato": "DA_APPLICARE", "esito": "", "aggiornato": now, **extra,
            }
            rows.append([str(record[h]) for h in APPROVED_HEADER])
            items.append({**base, "status": "queued",
                          "detail": "In coda nel Foglio: esegui solco-apply in Anteprima, poi Esegui."})

        for i in approved.get("keywords", []):
            if 0 <= i < len(proposal.keywords):
                kw = proposal.keywords[i]
                add("keywords", i, "keyword", kw, testo=kw.text, corrispondenza=kw.match_type.value)
        for i in approved.get("negative_keywords", []):
            if 0 <= i < len(proposal.negative_keywords):
                kw = proposal.negative_keywords[i]
                add("negative_keywords", i, "negativa", kw, testo=kw.text, corrispondenza=kw.match_type.value)
        for i in approved.get("ads", []):
            if 0 <= i < len(proposal.ads):
                ad = proposal.ads[i]
                if ad.issues:
                    items.append({"category": "ads", "index": i, "status": "skipped",
                                  "detail": f"Annuncio non valido: {ad.issues}"})
                    continue
                add("ads", i, "annuncio", ad, titoli=" | ".join(ad.headlines),
                    descrizioni=" | ".join(ad.descriptions), url=ad.final_url or "")
        for i in approved.get("bids", []):
            items.append({"category": "bids", "index": i, "status": "advisory_only",
                          "detail": "Modifica di offerta da eseguire manualmente in Google Ads."})
        return rows, items

    def queue_approved(self, proposal: Proposal) -> dict[str, Any]:
        rows, items = self.approved_rows(proposal)
        if rows:
            with self._client() as client:
                headers = self._auth(client)
                raw = self._raw(client, headers, APPROVED_TAB)
                if raw is None:
                    self._ensure_tab(client, headers, APPROVED_TAB)
                if not raw:
                    # Scheda nuova o vuota: prima l'intestazione.
                    rows = [APPROVED_HEADER, *rows]
                url = (f"{_SHEETS}/{self.sheet_id}/values/{quote(APPROVED_TAB)}:append"
                       "?valueInputOption=RAW&insertDataOption=INSERT_ROWS")
                resp = client.post(url, headers=headers, json={"values": rows})
                resp.raise_for_status()
        return {
            "mode": "sheet_queue",
            "reason": "Le modifiche non sono applicate qui: lancia solco-apply in Google Ads "
                      "(prima Anteprima, poi Esegui).",
            "items": items,
        }

    def _ensure_tab(self, client: httpx.Client, headers: dict[str, str], tab: str) -> None:
        resp = client.post(
            f"{_SHEETS}/{self.sheet_id}:batchUpdate",
            headers=headers,
            json={"requests": [{"addSheet": {"properties": {"title": tab}}}]},
        )
        if resp.status_code == 400 and "already exists" in resp.text:
            return
        resp.raise_for_status()
