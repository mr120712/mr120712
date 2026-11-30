"""Gli agenti consulenti e l'orchestratore.

Ogni agente è un prompt specializzato che restituisce JSON. L'orchestratore li
esegue in parallelo, raccoglie l'output e costruisce una `Proposal`. Nessun
agente applica nulla all'account e NON esiste l'agente "meta-programmatore":
non viene generato né eseguito codice a runtime.
"""

from __future__ import annotations

import asyncio
import json
import re
from typing import Any

import httpx

from .config import settings
from .llm import LlmError, LlmNotConfigured, generate_json
from .schemas import (
    RSA_DESCRIPTION_MAX,
    RSA_HEADLINE_MAX,
    AccountMetrics,
    AgentReport,
    BidRecommendation,
    KeywordItem,
    MatchType,
    NegativeKeywordItem,
    Proposal,
    ProposalStatus,
    RsaAd,
)
from .proposals import new_id

# name -> istruzione di sistema. Tutti chiariscono: solo proposte, mai esecuzione.
AGENT_SPECS: dict[str, str] = {
    "strategist": (
        "Sei il direttore di una campagna Google Ads per {domain}. Proponi una strategia "
        "sobria e misurabile per massimizzare le conversioni rispettando il budget. "
        "Restituisci JSON: {{\"notes\": [\"...\"]}} con 3-6 raccomandazioni concrete."
    ),
    "site_analyst": (
        "Analizzi {domain} (un servizio musicale). Dal testo del sito fornito estrai USP, "
        "generi/servizi, pubblico e angoli di vendita. Restituisci JSON: "
        "{{\"summary\": \"...\", \"usps\": [\"...\"], \"audience\": \"...\", \"notes\": [\"...\"]}}."
    ),
    "keyword_miner": (
        "Generi keyword ad alto intento di conversione per {domain}. Evita termini generici o "
        "a bassa intenzione. Restituisci JSON: {{\"keywords\": [{{\"text\": \"...\", "
        "\"match_type\": \"exact|phrase|broad\", \"rationale\": \"...\"}}]}} (max 25 voci)."
    ),
    "competitor_analyst": (
        "Individui nicchie e gap dei competitor musicali su Google Search per {domain}, a basso "
        "CPC. Restituisci JSON: {{\"notes\": [\"...\"], \"keywords\": [{{\"text\": \"...\", "
        "\"match_type\": \"phrase\", \"rationale\": \"...\"}}]}}."
    ),
    "copywriter_rsa": (
        "Scrivi annunci RSA per {domain}. VINCOLI RIGIDI: ogni titolo <= 30 caratteri, ogni "
        "descrizione <= 90 caratteri. Fornisci almeno 5 titoli e 3 descrizioni per annuncio. "
        "Restituisci JSON: {{\"ads\": [{{\"headlines\": [\"...\"], \"descriptions\": [\"...\"], "
        "\"final_url\": \"https://{domain}/...\"}}]}}."
    ),
    "audience_profiler": (
        "Definisci segmenti In-Market/Affinity e fasce orarie per chi cerca musica su {domain}. "
        "Restituisci JSON: {{\"notes\": [\"...\"]}}."
    ),
    "bid_quant": (
        "Dai consigli di offerta (CPC max / Target CPA) per {domain} basati SOLO sulle metriche "
        "reali fornite. Se mancano dati, dillo e non inventare numeri. Restituisci JSON: "
        "{{\"bids\": [{{\"scope\": \"account\", \"current\": null, \"recommended\": 0.0, "
        "\"metric\": \"target_cpa_eur\", \"rationale\": \"...\"}}]}}."
    ),
    "negative_guardian": (
        "Individua query dispersive da escludere per {domain} (es. 'gratis pirata', 'accordi pdf', "
        "'testi canzoni'). Restituisci JSON: {{\"negative_keywords\": [{{\"text\": \"...\", "
        "\"match_type\": \"phrase\", \"rationale\": \"...\"}}]}}."
    ),
    "landing_cro": (
        "Consiglia l'allineamento semantico fra keyword e pagine di {domain}. Restituisci JSON: "
        "{{\"notes\": [\"...\"]}}."
    ),
}


def _match(value: Any, default: MatchType = MatchType.PHRASE) -> MatchType:
    try:
        return MatchType(str(value).strip().lower())
    except Exception:
        return default


async def _fetch_site_text(url: str) -> str:
    """Testo visibile della pagina pubblica, best-effort (per il site_analyst)."""
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
            resp = await client.get(url, headers={"User-Agent": "ads-engine/1.0"})
            resp.raise_for_status()
            html = resp.text
    except Exception:
        return ""
    # Strip grezzo: via script/style, poi i tag.
    html = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", html)
    text = re.sub(r"(?s)<[^>]+>", " ", html)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:4000]


class Agent:
    def __init__(self, name: str, system_instruction: str) -> None:
        self.name = name
        self.system_instruction = system_instruction

    async def run(self, context: str) -> AgentReport:
        try:
            raw = await generate_json(self.system_instruction, context)
            return AgentReport(agent=self.name, ok=True, raw=raw, summary=raw.get("summary"))
        except LlmNotConfigured as exc:
            return AgentReport(agent=self.name, ok=False, error=str(exc))
        except (LlmError, json.JSONDecodeError) as exc:
            return AgentReport(agent=self.name, ok=False, error=str(exc))
        except Exception as exc:  # pragma: no cover - difensivo
            return AgentReport(agent=self.name, ok=False, error=f"Errore imprevisto: {exc}")


def validate_rsa(ad: RsaAd) -> RsaAd:
    issues: list[str] = []
    for h in ad.headlines:
        if len(h) > RSA_HEADLINE_MAX:
            issues.append(f"Titolo oltre {RSA_HEADLINE_MAX} caratteri: {h!r}")
    for d in ad.descriptions:
        if len(d) > RSA_DESCRIPTION_MAX:
            issues.append(f"Descrizione oltre {RSA_DESCRIPTION_MAX} caratteri: {d!r}")
    if len(ad.headlines) < 3:
        issues.append("Servono almeno 3 titoli.")
    if len(ad.descriptions) < 2:
        issues.append("Servono almeno 2 descrizioni.")
    ad.issues = issues
    return ad


def _build_proposal(
    domain: str, metrics: AccountMetrics, reports: list[AgentReport]
) -> Proposal:
    by_name = {r.agent: r for r in reports}

    keywords: list[KeywordItem] = []
    negatives: list[NegativeKeywordItem] = []
    ads: list[RsaAd] = []
    bids: list[BidRecommendation] = []
    notes: list[str] = []

    def raw(name: str) -> dict[str, Any]:
        r = by_name.get(name)
        return r.raw if r and r.ok else {}

    for item in raw("keyword_miner").get("keywords", []) or []:
        if isinstance(item, dict) and item.get("text"):
            keywords.append(
                KeywordItem(
                    text=str(item["text"]).strip(),
                    match_type=_match(item.get("match_type")),
                    rationale=item.get("rationale"),
                )
            )
    for item in raw("competitor_analyst").get("keywords", []) or []:
        if isinstance(item, dict) and item.get("text"):
            keywords.append(
                KeywordItem(
                    text=str(item["text"]).strip(),
                    match_type=_match(item.get("match_type")),
                    rationale=item.get("rationale"),
                )
            )
    # Dedup keyword (text+match_type), preservando l'ordine.
    seen: set[tuple[str, str]] = set()
    deduped: list[KeywordItem] = []
    for kw in keywords:
        key = (kw.text.lower(), kw.match_type.value)
        if key not in seen:
            seen.add(key)
            deduped.append(kw)
    keywords = deduped

    for item in raw("negative_guardian").get("negative_keywords", []) or []:
        if isinstance(item, dict) and item.get("text"):
            negatives.append(
                NegativeKeywordItem(
                    text=str(item["text"]).strip(),
                    match_type=_match(item.get("match_type")),
                    rationale=item.get("rationale"),
                )
            )

    for item in raw("copywriter_rsa").get("ads", []) or []:
        if isinstance(item, dict):
            ad = RsaAd(
                headlines=[str(h).strip() for h in item.get("headlines", []) if str(h).strip()],
                descriptions=[
                    str(d).strip() for d in item.get("descriptions", []) if str(d).strip()
                ],
                final_url=item.get("final_url"),
            )
            ads.append(validate_rsa(ad))

    for item in raw("bid_quant").get("bids", []) or []:
        if isinstance(item, dict):
            bids.append(
                BidRecommendation(
                    scope=str(item.get("scope", "account")),
                    current=item.get("current"),
                    recommended=item.get("recommended"),
                    metric=str(item.get("metric", "target_cpa_eur")),
                    rationale=item.get("rationale"),
                )
            )

    for name in ("strategist", "site_analyst", "competitor_analyst", "audience_profiler", "landing_cro"):
        for note in raw(name).get("notes", []) or []:
            if isinstance(note, str) and note.strip():
                notes.append(f"[{name}] {note.strip()}")
        summary = raw(name).get("summary")
        if isinstance(summary, str) and summary.strip():
            notes.append(f"[{name}] {summary.strip()}")

    return Proposal(
        id=new_id(),
        target_domain=domain,
        status=ProposalStatus.PENDING,
        metrics=metrics,
        reports=reports,
        keywords=keywords,
        negative_keywords=negatives,
        ads=ads,
        bids=bids,
        strategy_notes=notes,
    )


async def analyze(
    domain: str, metrics: AccountMetrics, operator_notes: str | None = None
) -> Proposal:
    """Esegue lo swarm consulente e costruisce una proposta (non applica nulla)."""
    site_text = await _fetch_site_text(f"https://{domain}")
    context = (
        f"Dominio target: {domain}\n"
        f"Metriche reali (7 giorni): {metrics.model_dump_json()}\n"
        f"Note operatore: {operator_notes or '-'}\n"
        f"Testo del sito (estratto): {site_text or '[non disponibile]'}\n\n"
        "Esegui il tuo compito e restituisci SOLO l'oggetto JSON richiesto dal tuo ruolo."
    )
    agents = [
        Agent(name, spec.format(domain=domain)) for name, spec in AGENT_SPECS.items()
    ]
    reports = await asyncio.gather(*(a.run(context) for a in agents))
    return _build_proposal(domain, metrics, list(reports))
