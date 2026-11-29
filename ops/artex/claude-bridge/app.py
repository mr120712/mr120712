import json
import hmac
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from fastapi import FastAPI, HTTPException, Header
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
PROVIDERS = {
    "anthropic": ("ANTHROPIC_API_KEY", "https://api.anthropic.com/v1"),
    "google": ("GEMINI_API_KEY", "https://generativelanguage.googleapis.com/v1beta"),
}
INSTRUCTIONS = (
    "Rispondi in italiano. Aiuta con i metadati dei cataloghi musicali. "
    "Distingui i dati forniti dai suggerimenti e indica cosa manca. "
    "Non inventare ISRC, titolari, licenze, quote o misurazioni audio. "
    "Non dichiarare verificati i diritti."
)


# Claude Bridge (ops/artex/claude-bridge on the VPS, public through Caddy on BRIDGE_PUBLIC_HOST):
# when CLAUDE_BRIDGE_URL and CLAUDE_BRIDGE_KEY are set, every Claude call goes there and is served
# by the owner's Claude subscription instead of the pay-per-token API. The bridge speaks the same
# Messages API but has no /v1/models, so its catalog is fixed (CLAUDE_BRIDGE_MODELS, comma-separated
# model ids; the bridge may still map them to its own tier with BRIDGE_MODEL_OVERRIDE).
BRIDGE_DEFAULT_MODELS = ("claude-sonnet-5-5", "claude-haiku-5-5")
BRIDGE_TIMEOUT_SECONDS = 35  # the CLI backend is slower than the API; the caller waits 40 s


def claude_bridge():
    url = os.getenv("CLAUDE_BRIDGE_URL", "").strip().rstrip("/")
    key = os.getenv("CLAUDE_BRIDGE_KEY", "").strip()
    if url.startswith("https://") and key:
        return url, key
    return None


def provider_target(provider):
    """(key, base URL, via bridge) for a provider."""
    bridge = claude_bridge() if provider == "anthropic" else None
    if bridge:
        return bridge[1], bridge[0] + "/v1", True
    env_name, base_url = PROVIDERS[provider]
    return (os.getenv(env_name) or "").strip(), base_url, False


def key_shape(key):
    """What is wrong with a key, never the key: its kind, length and stray characters."""
    kinds = (
        ("sk-ant-api", "chiave API standard"),
        ("sk-ant-admin", "chiave Admin (non vale per i messaggi)"),
        ("sk-ant-oat", "token OAuth di Claude Code (non è una chiave API)"),
    )
    fallback = "prefisso sk-ant- di tipo sconosciuto" if key.startswith("sk-ant-") else "non inizia con sk-ant-"
    kind = next((label for prefix, label in kinds if key.startswith(prefix)), fallback)
    flags = []
    if any(c in key for c in "\"'‘’“”«»"):
        flags.append("contiene virgolette")
    if any(c.isspace() for c in key):
        flags.append("contiene spazi")
    if "=" in key or ":" in key:
        flags.append("contiene = o : (incollato con il nome?)")
    if any(ord(c) > 126 for c in key):
        flags.append("caratteri non ASCII")
    return ", ".join([kind, f"{len(key)} caratteri", *flags])


def bridge_models():
    configured = [m.strip() for m in os.getenv("CLAUDE_BRIDGE_MODELS", "").split(",") if m.strip()]
    ids = configured or list(BRIDGE_DEFAULT_MODELS)
    return {model_id: f"{model_id} · Claude Bridge" for model_id in ids}


class AnalysisRequest(BaseModel):
    model: str = Field(min_length=3, max_length=200)
    prompt: str = Field(min_length=1, max_length=2000)


def request_provider(provider, path, payload=None):
    key, base_url, via_bridge = provider_target(provider)
    label = "Claude Bridge" if via_bridge else provider
    if not key:
        raise HTTPException(503, f"Provider {provider} da configurare.")

    headers = {
        # API keys go in x-api-key; Authorization: Bearer is only for OAuth tokens.
        "anthropic": {"x-api-key": key, "anthropic-version": "2023-06-01"},
        "google": {"x-goog-api-key": key},
    }[provider]
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode()
    request = Request(base_url + path, headers=headers, data=data)
    try:
        timeout = 5 if payload is None else (BRIDGE_TIMEOUT_SECONDS if via_bridge else 25)
        with urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except HTTPError as error:
        if provider == "anthropic" and not via_bridge and error.code == 400:
            try:
                detail = json.loads(error.read(8192)).get("error", {})
                message = str(detail.get("message", "")).lower()
            except (ValueError, AttributeError):
                message = ""
            # Return only fixed categories. Provider messages can contain account details.
            if "credit" in message or "billing" in message:
                raise HTTPException(503, "Anthropic segnala un problema di credito o fatturazione.") from error
            if "version" in message:
                raise HTTPException(502, "Anthropic rifiuta la versione API richiesta.") from error
            if "api key" in message or "api-key" in message or "authentication" in message:
                raise HTTPException(
                    503, f"Anthropic rifiuta le credenziali API (HTTP 400; chiave: {key_shape(key)})."
                ) from error
            if "workspace" in message or "organization" in message:
                raise HTTPException(503, "Anthropic segnala una restrizione del workspace o dell’organizzazione.") from error
        if error.code in (401, 402, 403) and provider == "anthropic" and not via_bridge:
            raise HTTPException(
                503, f"Anthropic rifiuta la chiave (HTTP {error.code}; chiave: {key_shape(key)})."
            ) from error
        if error.code in (401, 402, 403):
            if via_bridge:
                raise HTTPException(503, "Verifica la chiave del Claude Bridge.") from error
            raise HTTPException(
                503, f"{provider} ha rifiutato la chiave (HTTP {error.code}): verifica chiave e fatturazione."
            ) from error
        if error.code == 429:
            raise HTTPException(429, f"Limite di utilizzo raggiunto per {label}.") from error
        raise HTTPException(502, f"{label} ha rifiutato la richiesta (HTTP {error.code}).") from error
    except (URLError, TimeoutError, ValueError) as error:
        raise HTTPException(502, f"{label} non è disponibile.") from error


@lru_cache(maxsize=12)
def provider_models(provider, cache_window):
    models = {}
    cursor = None
    while True:
        if provider == "anthropic":
            query = {"limit": 100}
            if cursor:
                query["after_id"] = cursor
            page = request_provider(provider, "/models?" + urlencode(query))
            models.update({
                model["id"]: model.get("display_name", model["id"])
                for model in page["data"] if model["id"].startswith("claude-")
            })
            cursor = page.get("last_id") if page.get("has_more") else None
        else:
            query = {"pageSize": 100}
            if cursor:
                query["pageToken"] = cursor
            page = request_provider(provider, "/models?" + urlencode(query))
            models.update({
                model["name"].removeprefix("models/"): model.get("displayName", model["name"])
                for model in page.get("models", [])
                if model["name"].startswith("models/gemini-")
                and "generateContent" in model.get("supportedGenerationMethods", [])
                and not any(part in model["name"] for part in ("image", "tts", "audio", "live"))
            })
            cursor = page.get("nextPageToken")
        if not cursor:
            return models


# Same rule as src/lib/business/solco-ai-models.ts: no high-end models (Opus, Fable, Gemini Pro)
# billed per question. SOLCO_AI_ALLOWED_MODELS ("provider/model", comma-separated) replaces it.
DEFAULT_ALLOWED = (
    re.compile(r"^anthropic/claude-haiku-"),
    re.compile(r"^anthropic/claude-sonnet-"),
    re.compile(r"^google/gemini-[\w.-]*flash"),
)


def model_allowed(qualified):
    configured = [m.strip() for m in os.getenv("SOLCO_AI_ALLOWED_MODELS", "").split(",") if m.strip()]
    if configured:
        return qualified in configured
    return any(pattern.match(qualified) for pattern in DEFAULT_ALLOWED)


def catalog(provider):
    if provider == "anthropic" and claude_bridge():
        available = bridge_models()
    else:
        available = provider_models(provider, int(time.monotonic() // 300))
    return {
        model_id: name
        for model_id, name in available.items()
        if model_allowed(f"{provider}/{model_id}")
    }


def provider_status(provider):
    """(provider, status, models, reason): reason says why a provider has no models, never a key."""
    if not provider_target(provider)[0]:
        return provider, "missing_key", {}, "chiave non impostata in questo deployment"
    try:
        available = catalog(provider)
    except HTTPException as error:
        return provider, "unavailable", {}, str(error.detail)
    except (KeyError, TypeError):
        return provider, "unavailable", {}, "risposta inattesa dall'elenco dei modelli"
    if not available:
        return provider, "unavailable", {}, "nessun modello permesso nell'elenco del provider"
    return provider, "ready", available, ""


@app.get("/")
def landing():
    return FileResponse(Path(__file__).with_name("index.html"), media_type="text/html")


@app.get("/api/models")
def models():
    if os.getenv("VERCEL_ENV") not in {"preview", "production"}:
        raise HTTPException(403, "Catalogo disponibile nel servizio protetto.")
    entries = []
    statuses = {}
    reasons = {}
    with ThreadPoolExecutor(max_workers=len(PROVIDERS)) as pool:
        for provider, status, available, reason in pool.map(provider_status, PROVIDERS):
            statuses[provider] = status
            if reason:
                reasons[provider] = reason
            entries.extend({"id": f"{provider}/{model_id}", "name": name, "provider": provider}
                           for model_id, name in sorted(available.items()))
    return {"models": entries, "providers": statuses, "reasons": reasons}


@app.post("/api/analyze")
def analyze(body: AnalysisRequest, authorization: str = Header(default="")):
    secret = os.getenv("SOLCO_AI_BRIDGE_SECRET")
    if not secret or not hmac.compare_digest(authorization.encode(), ("Bearer " + secret).encode()):
        raise HTTPException(403, "Usa la sessione Solcomusic per accedere.")
    if os.getenv("VERCEL_ENV") not in {"preview", "production"}:
        raise HTTPException(403, "Analisi disponibile nel servizio protetto.")
    provider, _, model = body.model.partition("/")
    if provider not in PROVIDERS or not model or model not in catalog(provider):
        raise HTTPException(400, "Modello non disponibile.")
    prompt = body.prompt.strip()
    if not prompt:
        raise HTTPException(400, "Inserisci una domanda.")
    if provider == "anthropic":
        result = request_provider(provider, "/messages", {
            "model": model, "system": INSTRUCTIONS,
            "messages": [{"role": "user", "content": prompt}], "max_tokens": 1000,
        })
        blocks = [part for part in result.get("content", []) if part.get("type") == "text"]
    else:
        result = request_provider(provider, f"/models/{quote(model, safe='')}:generateContent", {
            "systemInstruction": {"parts": [{"text": INSTRUCTIONS}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"maxOutputTokens": 1000},
        })
        candidates = result.get("candidates") or [{}]
        blocks = [part for part in candidates[0].get("content", {}).get("parts", [])
                  if not part.get("thought")]
    answer = "\n".join(part["text"] for part in blocks if part.get("text"))
    if not answer:
        raise HTTPException(502, "Il modello non ha restituito testo.")
    return {"model": body.model, "answer": answer}
