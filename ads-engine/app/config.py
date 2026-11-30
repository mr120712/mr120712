"""Configurazione: tutto da variabili d'ambiente, nessun segreto nel codice.

I valori sensibili (chiave Gemini, ID account, credenziali OAuth) NON vivono
qui: si leggono dall'ambiente o da file ignorati da git. Un `.env` locale viene
caricato se presente (python-dotenv), ma non è obbligatorio.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

try:  # dotenv è comodo ma non indispensabile
    from dotenv import load_dotenv

    load_dotenv()
except Exception:  # pragma: no cover - percorso raro
    pass

BASE_DIR = Path(__file__).resolve().parent.parent


def _bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    target_domain: str
    gemini_api_key: str | None
    gemini_model: str
    google_ads_customer_id: str | None
    google_ads_yaml: str
    # Doppia guardia: anche con credenziali valide, l'apply resta un dry-run
    # finché questo flag non è esplicitamente True.
    apply_enabled: bool
    data_dir: Path
    # Versione dell'API Google Ads per le chiamate REST.
    google_ads_api_version: str
    # Fonte dei dati Google Ads: "api" (serve accesso Basic) o "sheet" (Foglio
    # scritto dallo script Google Ads, nessuna approvazione necessaria).
    ads_data_source: str
    google_ads_sheet_id: str | None
    # Gemini: "aistudio" (chiave API, credito prepagato AI Studio) oppure
    # "vertex" (Vertex AI nel progetto Google Cloud, scalato dai crediti Cloud).
    llm_provider: str
    vertex_project: str | None
    vertex_location: str
    # Frasi vietate negli annunci e nelle keyword (promesse non verificate).
    forbidden_claims: tuple[str, ...]

    @property
    def target_url(self) -> str:
        return f"https://{self.target_domain}"

    @property
    def llm_configured(self) -> bool:
        if self.llm_provider == "vertex":
            # Le credenziali OAuth stanno in google-ads.yaml: qui basta il progetto.
            return bool(self.vertex_project)
        return bool(self.gemini_api_key)


def load_settings() -> Settings:
    data_dir = Path(os.getenv("ADS_ENGINE_DATA_DIR", BASE_DIR / "data"))
    data_dir.mkdir(parents=True, exist_ok=True)
    return Settings(
        target_domain=os.getenv("TARGET_DOMAIN", "solcomusic.online").strip(),
        gemini_api_key=(os.getenv("GEMINI_API_KEY") or "").strip() or None,
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-3.8-flash").strip(),
        google_ads_customer_id=(os.getenv("GOOGLE_ADS_CUSTOMER_ID") or "").strip() or None,
        google_ads_yaml=os.getenv("GOOGLE_ADS_YAML", "google-ads.yaml").strip(),
        apply_enabled=_bool("GOOGLE_ADS_APPLY_ENABLED", False),
        data_dir=data_dir,
        google_ads_api_version=os.getenv("GOOGLE_ADS_API_VERSION", "v26").strip(),
        ads_data_source=os.getenv("ADS_DATA_SOURCE", "api").strip().lower(),
        google_ads_sheet_id=(os.getenv("GOOGLE_ADS_SHEET_ID") or "").strip() or None,
        llm_provider=os.getenv("LLM_PROVIDER", "aistudio").strip().lower(),
        vertex_project=(os.getenv("VERTEX_PROJECT") or "").strip() or None,
        vertex_location=os.getenv("VERTEX_LOCATION", "global").strip(),
        forbidden_claims=tuple(
            c.strip().lower()
            for c in os.getenv(
                "ADS_FORBIDDEN_CLAIMS",
                "illimitat,senza limiti,senza vincoli,senza impegno,senza carta,brani al mese,gratis per sempre",
            ).split(",")
            if c.strip()
        ),
    )


settings = load_settings()
