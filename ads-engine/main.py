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
from app.schemas import (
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
    )


@app.post("/analyze", response_model=Proposal)
async def run_analyze(req: AnalyzeRequest) -> Proposal:
    domain = (req.target_domain or settings.target_domain).strip()
    metrics = connector.fetch_metrics()
    proposal = await analyze(domain, metrics, req.operator_notes)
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
    if proposal.status == ProposalStatus.APPLIED:
        raise HTTPException(status_code=409, detail="Proposta già applicata.")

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
