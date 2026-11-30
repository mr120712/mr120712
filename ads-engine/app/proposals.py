"""Persistenza delle proposte su disco (JSON per file).

Niente database: le proposte sono operator-local e vivono in `data/` (ignorata
da git). Ogni proposta è un file `<id>.json`.
"""

from __future__ import annotations

import json
import secrets
from datetime import datetime, timezone

from .config import settings
from .schemas import Proposal


def new_id() -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return f"{stamp}-{secrets.token_hex(3)}"


def _path(proposal_id: str) -> str:
    # Nessun path traversal: teniamo solo caratteri sicuri.
    safe = "".join(c for c in proposal_id if c.isalnum() or c in "-_")
    return str(settings.data_dir / f"{safe}.json")


def save(proposal: Proposal) -> Proposal:
    proposal.updated_at = datetime.now(timezone.utc).isoformat()
    with open(_path(proposal.id), "w", encoding="utf-8") as f:
        f.write(proposal.model_dump_json(indent=2))
    return proposal


def load(proposal_id: str) -> Proposal | None:
    path = _path(proposal_id)
    try:
        with open(path, encoding="utf-8") as f:
            return Proposal.model_validate_json(f.read())
    except FileNotFoundError:
        return None


def list_all() -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for path in sorted(settings.data_dir.glob("*.json"), reverse=True):
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            out.append(
                {
                    "id": data.get("id", path.stem),
                    "status": data.get("status", "unknown"),
                    "created_at": data.get("created_at", ""),
                    "target_domain": data.get("target_domain", ""),
                }
            )
        except Exception:
            continue
    return out
