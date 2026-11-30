"""Modelli dati condivisi fra agenti, store delle proposte e API."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, Field

# Limiti Google Ads per gli annunci RSA (caratteri).
RSA_HEADLINE_MAX = 30
RSA_DESCRIPTION_MAX = 90


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class MatchType(str, Enum):
    EXACT = "exact"
    PHRASE = "phrase"
    BROAD = "broad"


class KeywordItem(BaseModel):
    text: str
    match_type: MatchType = MatchType.PHRASE
    rationale: str | None = None
    # Dove andrebbe inserita, se l'agente lo sa dedurre.
    ad_group_id: str | None = None
    # Destinazione nell'account (nomi come nel Foglio dello script Google Ads).
    account_id: str | None = None
    campaign: str | None = None
    ad_group: str | None = None


class NegativeKeywordItem(BaseModel):
    text: str
    match_type: MatchType = MatchType.PHRASE
    rationale: str | None = None
    ad_group_id: str | None = None
    # Le escluse si aggiungono a livello di campagna.
    # Destinazione nell'account (nomi come nel Foglio dello script Google Ads).
    account_id: str | None = None
    campaign: str | None = None


class RsaAd(BaseModel):
    headlines: list[str] = Field(default_factory=list)
    descriptions: list[str] = Field(default_factory=list)
    final_url: str | None = None
    ad_group_id: str | None = None
    # Destinazione nell'account (nomi come nel Foglio dello script Google Ads).
    account_id: str | None = None
    campaign: str | None = None
    ad_group: str | None = None
    # Riempito in fase di validazione: elenco dei problemi (titoli/descrizioni
    # oltre il limite di caratteri, troppo pochi titoli, ecc.).
    issues: list[str] = Field(default_factory=list)


class BidRecommendation(BaseModel):
    scope: str  # es. "campaign:123" o "account"
    current: float | None = None
    recommended: float | None = None
    metric: str = "target_cpa_eur"
    rationale: str | None = None


class AgentReport(BaseModel):
    agent: str
    ok: bool = True
    error: str | None = None
    summary: str | None = None
    raw: dict[str, Any] = Field(default_factory=dict)


class AccountMetrics(BaseModel):
    connected: bool
    note: str | None = None
    impressions: int | None = None
    clicks: int | None = None
    conversions: float | None = None
    cost_eur: float | None = None
    ctr_pct: float | None = None
    cpa_eur: float | None = None
    # Solo per un account manager: dettaglio per account cliente (None altrimenti).
    accounts: list[dict[str, Any]] | None = None


class ProposalStatus(str, Enum):
    PENDING = "pending"
    APPROVED = "approved"
    # Modifiche scritte nel Foglio, in attesa dello script solco-apply.
    QUEUED = "queued"
    APPLIED = "applied"
    DISCARDED = "discarded"


class Proposal(BaseModel):
    id: str
    created_at: str = Field(default_factory=_now)
    updated_at: str = Field(default_factory=_now)
    target_domain: str
    status: ProposalStatus = ProposalStatus.PENDING

    metrics: AccountMetrics
    reports: list[AgentReport] = Field(default_factory=list)

    keywords: list[KeywordItem] = Field(default_factory=list)
    negative_keywords: list[NegativeKeywordItem] = Field(default_factory=list)
    ads: list[RsaAd] = Field(default_factory=list)
    bids: list[BidRecommendation] = Field(default_factory=list)
    strategy_notes: list[str] = Field(default_factory=list)

    # Indici degli elementi approvati dall'operatore (per categoria).
    approved: dict[str, list[int]] = Field(default_factory=dict)
    apply_result: dict[str, Any] | None = None


class ApproveRequest(BaseModel):
    # Mappa categoria -> indici approvati. Categorie valide:
    # "keywords", "negative_keywords", "ads", "bids".
    keywords: list[int] = Field(default_factory=list)
    negative_keywords: list[int] = Field(default_factory=list)
    ads: list[int] = Field(default_factory=list)
    bids: list[int] = Field(default_factory=list)


class AnalyzeRequest(BaseModel):
    # Permette di sovrascrivere il dominio per una singola analisi.
    target_domain: str | None = None
    # Note libere dall'operatore passate agli agenti come contesto.
    operator_notes: str | None = None


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    target_domain: str
    llm_configured: bool
    ads_connected: bool
    apply_enabled: bool
    data_source: str = "api"
    sheet_configured: bool = False
