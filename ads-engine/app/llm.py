"""Wrapper sottile su Gemini (google-genai).

Un'unica porta verso l'LLM. Se la chiave non è configurata, `generate_json`
solleva `LlmNotConfigured` e gli agenti lo trasformano in un report `ok=False`
invece di far crollare l'intero servizio.
"""

from __future__ import annotations

import json
from typing import Any

from .config import settings


class LlmNotConfigured(RuntimeError):
    pass


class LlmError(RuntimeError):
    pass


_client = None


def _vertex_credentials():
    """Credenziali OAuth (google-ads.yaml) per Vertex AI: servono lo scope cloud-platform."""
    import yaml  # type: ignore
    from google.oauth2.credentials import Credentials  # type: ignore

    try:
        with open(settings.google_ads_yaml, encoding="utf-8") as f:
            data = yaml.safe_load(f) or {}
    except FileNotFoundError as exc:
        raise LlmNotConfigured(
            f"Vertex AI: file credenziali '{settings.google_ads_yaml}' assente."
        ) from exc
    fields = ("client_id", "client_secret", "refresh_token")
    missing = [k for k in fields if not str(data.get(k) or "").strip()]
    if missing:
        raise LlmNotConfigured(f"Vertex AI: credenziali OAuth incomplete, manca {', '.join(missing)}.")
    return Credentials(
        token=None,
        refresh_token=str(data["refresh_token"]).strip(),
        client_id=str(data["client_id"]).strip(),
        client_secret=str(data["client_secret"]).strip(),
        token_uri="https://oauth2.googleapis.com/token",
        scopes=["https://www.googleapis.com/auth/cloud-platform"],
    )


def _get_client():
    global _client
    if not settings.llm_configured:
        if settings.llm_provider == "vertex":
            raise LlmNotConfigured("LLM_PROVIDER=vertex ma VERTEX_PROJECT non è impostato.")
        raise LlmNotConfigured(
            "GEMINI_API_KEY non impostata. Mettila nel file .env (non in chat, mai committata)."
        )
    if _client is None:
        # Import ritardato: il servizio parte anche senza il pacchetto installato
        # finché non si chiama davvero l'LLM.
        from google import genai  # type: ignore

        if settings.llm_provider == "vertex":
            # Gemini su Vertex AI: fatturato al progetto Google Cloud (crediti Cloud).
            _client = genai.Client(
                vertexai=True,
                project=settings.vertex_project,
                location=settings.vertex_location,
                credentials=_vertex_credentials(),
            )
        else:
            _client = genai.Client(api_key=settings.gemini_api_key)
    return _client


def _coerce_json(text: str) -> dict[str, Any]:
    text = (text or "").strip()
    if not text:
        raise LlmError("Risposta vuota dall'LLM.")
    # Gemini con response_mime_type=application/json di norma restituisce JSON
    # puro; in caso di sbavature proviamo a isolare l'oggetto.
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            return json.loads(text[start : end + 1])
        raise LlmError("Impossibile interpretare la risposta dell'LLM come JSON.")


async def generate_json(system_instruction: str, prompt: str) -> dict[str, Any]:
    """Chiede all'LLM un oggetto JSON e lo restituisce come dict.

    Deterministico quanto possibile (temperature bassa). Solleva eccezioni
    tipizzate che gli agenti gestiscono.
    """
    client = _get_client()
    from google.genai import types  # type: ignore

    try:
        response = await client.aio.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                response_mime_type="application/json",
                temperature=0.2,
            ),
        )
    except Exception as exc:  # pragma: no cover - dipende dalla rete
        raise LlmError(f"Chiamata a Gemini fallita: {exc}") from exc

    return _coerce_json(response.text or "")
