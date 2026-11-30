"""API del consulente Google Ads per solcomusic.online.

Flusso sicuro, con l'operatore sempre in mezzo:
  1. POST /analyze              -> genera una PROPOSTA (non applica nulla)
  2. GET  /proposals            -> elenco
  3. GET  /proposals/{id}       -> dettaglio (keyword, negative, annunci, offerte, note)
  4. POST /proposals/{id}/approve -> l'operatore sceglie COSA approvare
  5. POST /proposals/{id}/apply   -> applica SOLO gli approvati (dry-run se non abilitato)

Nessun loop autonomo, nessuna spesa automatica, nessun codice auto-generato.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

from app.agents import analyze
from app.config import settings
from app.google_ads import connector
from app.proposals import list_all, load, save
from app.sheets import SheetSource
from app.schemas import (
    AccountMetrics,
    AnalyzeRequest,
    ApproveRequest,
    HealthResponse,
    Proposal,
    ProposalStatus,
)

app = FastAPI(
    title="ads-engine — consulente Google Ads",
    version="1.0.0",
    description="Analizza e propone ottimizzazioni Google Ads. Applica solo ciò che approvi.",
)


_WEB_DIR = Path(__file__).resolve().parent / "web"


@app.get("/", include_in_schema=False)
async def ui() -> FileResponse:
    """Console operatore: sfoglia, approva e applica le proposte."""
    return FileResponse(_WEB_DIR / "index.html")


@app.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(
        target_domain=settings.target_domain,
        llm_configured=settings.llm_configured,
        ads_connected=connector.connected,
        apply_enabled=settings.apply_enabled,
        data_source=settings.ads_data_source,
        sheet_configured=_sheet().configured,
    )


def _sheet() -> SheetSource:
    return SheetSource(connector)


def _use_sheet() -> bool:
    return settings.ads_data_source == "sheet"


@app.post("/analyze", response_model=Proposal)
async def run_analyze(req: AnalyzeRequest) -> Proposal:
    domain = (req.target_domain or settings.target_domain).strip()
    account_data = None
    if _use_sheet():
        sheet = _sheet()
        if not sheet.configured:
            metrics = AccountMetrics(
                connected=False,
                note="ADS_DATA_SOURCE=sheet ma manca GOOGLE_ADS_SHEET_ID o l'autorizzazione OAuth.",
            )
        else:
            try:
                account_data = sheet.snapshot()
                metrics = sheet.metrics_from(account_data)
            except Exception as exc:  # rete / permessi del Foglio
                metrics = AccountMetrics(connected=False, note=f"Lettura del Foglio fallita: {exc}")
    else:
        metrics = connector.fetch_metrics()
    proposal = await analyze(domain, metrics, req.operator_notes, account_data=account_data)
    save(proposal)
    return proposal


@app.get("/proposals")
async def get_proposals() -> dict:
    return {"proposals": list_all()}


@app.get("/proposals/{proposal_id}", response_model=Proposal)
async def get_proposal(proposal_id: str) -> Proposal:
    proposal = load(proposal_id)
    if proposal is None:
        raise HTTPException(status_code=404, detail="Proposta non trovata.")
    return proposal


@app.post("/proposals/{proposal_id}/approve", response_model=Proposal)
async def approve_proposal(proposal_id: str, req: ApproveRequest) -> Proposal:
    proposal = load(proposal_id)
    if proposal is None:
        raise HTTPException(status_code=404, detail="Proposta non trovata.")
    if proposal.status in (ProposalStatus.APPLIED, ProposalStatus.QUEUED):
        raise HTTPException(
            status_code=409,
            detail="Proposta già applicata o già in coda nel Foglio: crea una nuova analisi.",
        )

    def bounded(idxs: list[int], length: int) -> list[int]:
        return sorted({i for i in idxs if 0 <= i < length})

    proposal.approved = {
        "keywords": bounded(req.keywords, len(proposal.keywords)),
        "negative_keywords": bounded(req.negative_keywords, len(proposal.negative_keywords)),
        "ads": bounded(req.ads, len(proposal.ads)),
        "bids": bounded(req.bids, len(proposal.bids)),
    }
    proposal.status = ProposalStatus.APPROVED
    save(proposal)
    return proposal


@app.post("/proposals/{proposal_id}/apply", response_model=Proposal)
async def apply_proposal(proposal_id: str) -> Proposal:
    proposal = load(proposal_id)
    if proposal is None:
        raise HTTPException(status_code=404, detail="Proposta non trovata.")
    if proposal.status != ProposalStatus.APPROVED:
        raise HTTPException(
            status_code=409,
            detail="Approva prima gli elementi da applicare (stato richiesto: approved).",
        )
    if _use_sheet():
        # Nessuna modifica diretta: le righe approvate vanno nel Foglio e le
        # applica lo script solco-apply in Google Ads (prima Anteprima).
        try:
            result = _sheet().queue_approved(proposal)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Scrittura nel Foglio fallita: {exc}") from exc
        proposal.apply_result = result
        if any(i.get("status") == "queued" for i in result.get("items", [])):
            proposal.status = ProposalStatus.QUEUED
        save(proposal)
        return proposal
    result = connector.apply_approved(proposal)
    proposal.apply_result = result
    # Diventa "applied" solo se qualcosa è stato davvero scritto sull'account.
    if result.get("mode") == "live" and any(
        i.get("status") == "applied" for i in result.get("items", [])
    ):
        proposal.status = ProposalStatus.APPLIED
    save(proposal)
    return proposal


@app.post("/proposals/{proposal_id}/discard", response_model=Proposal)
async def discard_proposal(proposal_id: str) -> Proposal:
    proposal = load(proposal_id)
    if proposal is None:
        raise HTTPException(status_code=404, detail="Proposta non trovata.")
    proposal.status = ProposalStatus.DISCARDED
    save(proposal)
    return proposal
