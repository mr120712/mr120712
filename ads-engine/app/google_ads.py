"""Connettore Google Ads: LETTURA metriche reali + APPLY sotto doppia guardia.

Sicurezza:
- la lettura è innocua;
- l'apply modifica l'account SOLO se (1) il client è connesso con credenziali
  valide E (2) `GOOGLE_ADS_APPLY_ENABLED=true`. Altrimenti restituisce un
  dry-run che mostra cosa verrebbe fatto, senza toccare nulla;
- le offerte (bid) non vengono mai applicate automaticamente: sono ad alto
  impatto economico e restano consigli da eseguire a mano.
"""

from __future__ import annotations

import os
from typing import Any

from .config import settings
from .schemas import AccountMetrics, Proposal


class GoogleAdsConnector:
    def __init__(self) -> None:
        self.customer_id = (settings.google_ads_customer_id or "").replace("-", "").strip()
        self.client = None
        self.connect_error: str | None = None
        self._try_connect()

    # -- connessione --------------------------------------------------------
    def _try_connect(self) -> None:
        if not self.customer_id:
            self.connect_error = "GOOGLE_ADS_CUSTOMER_ID non impostato."
            return
        yaml_path = settings.google_ads_yaml
        if not os.path.exists(yaml_path):
            self.connect_error = f"File credenziali '{yaml_path}' assente."
            return
        try:
            from google.ads.googleads.client import GoogleAdsClient  # type: ignore

            self.client = GoogleAdsClient.load_from_storage(yaml_path)
        except Exception as exc:  # pragma: no cover - dipende dall'ambiente
            self.connect_error = f"Caricamento credenziali fallito: {exc}"
            self.client = None

    @property
    def connected(self) -> bool:
        return self.client is not None

    # -- lettura ------------------------------------------------------------
    def fetch_metrics(self) -> AccountMetrics:
        """Metriche REALI degli ultimi 7 giorni. Mai numeri inventati."""
        if not self.connected:
            return AccountMetrics(
                connected=False,
                note=self.connect_error or "Account Google Ads non connesso.",
            )
        try:
            service = self.client.get_service("GoogleAdsService")  # type: ignore[union-attr]
            query = (
                "SELECT metrics.impressions, metrics.clicks, metrics.conversions, "
                "metrics.cost_micros FROM campaign "
                "WHERE segments.date DURING LAST_7_DAYS AND campaign.status = 'ENABLED'"
            )
            stream = service.search_stream(customer_id=self.customer_id, query=query)
            impressions = clicks = 0
            conversions = cost = 0.0
            for batch in stream:
                for row in batch.results:
                    impressions += row.metrics.impressions
                    clicks += row.metrics.clicks
                    conversions += row.metrics.conversions
                    cost += row.metrics.cost_micros / 1_000_000
            ctr = round((clicks / impressions) * 100, 2) if impressions else 0.0
            cpa = round(cost / conversions, 2) if conversions else None
            return AccountMetrics(
                connected=True,
                impressions=impressions,
                clicks=clicks,
                conversions=round(conversions, 2),
                cost_eur=round(cost, 2),
                ctr_pct=ctr,
                cpa_eur=cpa,
            )
        except Exception as exc:  # pragma: no cover - dipende dalla rete
            return AccountMetrics(connected=False, note=f"Lettura metriche fallita: {exc}")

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

        for idx, kw in picked("keywords", proposal.keywords):
            results["items"].append(
                self._apply_keyword(kw, negative=False, idx=idx, live=live)
            )
        for idx, kw in picked("negative_keywords", proposal.negative_keywords):
            results["items"].append(
                self._apply_keyword(kw, negative=True, idx=idx, live=live)
            )
        for idx, ad in picked("ads", proposal.ads):
            results["items"].append(self._apply_rsa(ad, idx=idx, live=live))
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

    def _apply_keyword(self, kw: Any, *, negative: bool, idx: int, live: bool) -> dict[str, Any]:
        category = "negative_keywords" if negative else "keywords"
        base = {"category": category, "index": idx, "text": kw.text}
        if not kw.ad_group_id:
            return {**base, "status": "skipped", "detail": "Manca ad_group_id."}
        if not live:
            return {**base, "status": "dry_run", "detail": "Verrebbe creata la keyword."}
        try:  # pragma: no cover - richiede account reale
            service = self.client.get_service("AdGroupCriterionService")  # type: ignore[union-attr]
            op = self.client.get_type("AdGroupCriterionOperation")  # type: ignore[union-attr]
            crit = op.create
            crit.ad_group = self.client.get_service("AdGroupService").ad_group_path(  # type: ignore[union-attr]
                self.customer_id, kw.ad_group_id
            )
            crit.negative = negative
            crit.keyword.text = kw.text
            enum = self.client.enums.KeywordMatchTypeEnum  # type: ignore[union-attr]
            crit.keyword.match_type = {
                "exact": enum.EXACT,
                "phrase": enum.PHRASE,
                "broad": enum.BROAD,
            }[kw.match_type.value]
            resp = service.mutate_ad_group_criteria(
                customer_id=self.customer_id, operations=[op]
            )
            name = resp.results[0].resource_name
            return {**base, "status": "applied", "resource_name": name}
        except Exception as exc:
            return {**base, "status": "error", "detail": str(exc)}

    def _apply_rsa(self, ad: Any, *, idx: int, live: bool) -> dict[str, Any]:
        base = {"category": "ads", "index": idx}
        if ad.issues:
            return {**base, "status": "skipped", "detail": f"Annuncio non valido: {ad.issues}"}
        if not ad.ad_group_id:
            return {**base, "status": "skipped", "detail": "Manca ad_group_id."}
        if not live:
            return {**base, "status": "dry_run", "detail": "Verrebbe creato l'annuncio RSA."}
        try:  # pragma: no cover - richiede account reale
            service = self.client.get_service("AdGroupAdService")  # type: ignore[union-attr]
            op = self.client.get_type("AdGroupAdOperation")  # type: ignore[union-attr]
            ad_group_ad = op.create
            ad_group_ad.ad_group = self.client.get_service("AdGroupService").ad_group_path(  # type: ignore[union-attr]
                self.customer_id, ad.ad_group_id
            )
            rsa = ad_group_ad.ad.responsive_search_ad
            for text in ad.headlines:
                asset = self.client.get_type("AdTextAsset")  # type: ignore[union-attr]
                asset.text = text
                rsa.headlines.append(asset)
            for text in ad.descriptions:
                asset = self.client.get_type("AdTextAsset")  # type: ignore[union-attr]
                asset.text = text
                rsa.descriptions.append(asset)
            if ad.final_url:
                ad_group_ad.ad.final_urls.append(ad.final_url)
            resp = service.mutate_ad_group_ads(customer_id=self.customer_id, operations=[op])
            return {**base, "status": "applied", "resource_name": resp.results[0].resource_name}
        except Exception as exc:
            return {**base, "status": "error", "detail": str(exc)}


connector = GoogleAdsConnector()
