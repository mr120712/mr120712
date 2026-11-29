import json
import hmac
import os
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
    "openai": ("OPENAI_API_KEY", "https://api.openai.com/v1"),
    "anthropic": ("ANTHROPIC_API_KEY", "https://api.anthropic.com/v1"),
    "google": ("GEMINI_API_KEY", "https://generativelanguage.googleapis.com/v1beta"),
}
INSTRUCTIONS = (
    "Rispondi in italiano. Aiuta con i metadati dei cataloghi musicali. "
    "Distingui i dati forniti dai suggerimenti e indica cosa manca. "
    "Non inventare ISRC, titolari, licenze, quote o misurazioni audio. "
    "Non dichiarare verificati i diritti."
)


class AnalysisRequest(BaseModel):
    model: str = Field(min_length=3, max_length=200)
    prompt: str = Field(min_length=1, max_length=2000)


def request_provider(provider, path, payload=None):
    env_name, base_url = PROVIDERS[provider]
    key = os.getenv(env_name)
    if not key:
        raise HTTPException(503, f"Provider {provider} da configurare.")

    headers = {
        "openai": {"Authorization": f"Bearer {key}"},
        "anthropic": {"Authorization": f"Bearer {key}", "anthropic-version": "2026-10-21"},
        "google": {"x-goog-api-key": key},
    }[provider]
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode()
    request = Request(base_url + path, headers=headers, data=data)
    try:
        with urlopen(request, timeout=25 if payload is not None else 5) as response:
            return json.load(response)
    except HTTPError as error:
        if error.code in (401, 402, 403):
            raise HTTPException(503, f"Verifica l’accesso e la fatturazione di {provider}.") from error
        if error.code == 429:
            try:
                details = json.loads(error.read(8192)).get("error", {})
            except (ValueError, AttributeError):
                details = {}
            if provider == "openai" and isinstance(details, dict):
                codes = (details.get("code"), details.get("type"))
                message = str(details.get("message", "")).lower()
                if ("insufficient_quota" in codes or "billing_hard_limit_reached" in codes
                        or "exceeded your current quota" in message or "insufficient credits" in message):
                    raise HTTPException(429, "Quota API OpenAI esaurita. Il gestore deve verificare il credito e i limiti del progetto OpenAI.") from error
                if "rate_limit_exceeded" in codes or "rate_limit_error" in codes or "rate limit" in message:
                    retry = error.headers.get("Retry-After", "")
                    wait = f" Riprova tra {retry} secondi." if retry.isdigit() and len(retry) < 6 else " Riprova più tardi."
                    raise HTTPException(429, "Limite di frequenza OpenAI." + wait) from error
                raise HTTPException(429, "OpenAI ha rifiutato la richiesta (429). La causa specifica non è indicata.") from error
            raise HTTPException(429, f"Limite di utilizzo raggiunto per {provider}.") from error
        raise HTTPException(502, f"Il provider {provider} ha rifiutato la richiesta.") from error
    except (URLError, TimeoutError, ValueError) as error:
        raise HTTPException(502, f"Il provider {provider} non è disponibile.") from error


@lru_cache(maxsize=12)
def provider_models(provider, cache_window):
    if provider == "openai":
        models = request_provider(provider, "/models")["data"]
        return {
            model["id"]: model["id"]
            for model in models
            if model["id"].startswith(("gpt-", "o1", "o3", "o4", "chatgpt-", "codex-"))
            and not any(part in model["id"] for part in (
                "audio", "realtime", "transcribe", "tts", "image", "search", "instruct"
            ))
        }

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


def catalog(provider):
    return provider_models(provider, int(time.monotonic() // 300))


def provider_status(provider):
    if not os.getenv(PROVIDERS[provider][0]):
        return provider, "missing_key", {}
    try:
        return provider, "ready", catalog(provider)
    except (HTTPException, KeyError, TypeError):
        return provider, "unavailable", {}


@app.get("/")
def landing():
    return FileResponse(Path(__file__).with_name("index.html"), media_type="text/html")


@app.get("/api/models")
def models():
    if os.getenv("VERCEL_ENV") not in {"preview", "production"}:
        raise HTTPException(403, "Catalogo disponibile nel servizio protetto.")
    entries = []
    statuses = {}
    with ThreadPoolExecutor(max_workers=len(PROVIDERS)) as pool:
        for provider, status, available in pool.map(provider_status, PROVIDERS):
            statuses[provider] = status
            entries.extend({"id": f"{provider}/{model_id}", "name": name, "provider": provider}
                           for model_id, name in sorted(available.items()))
    return {"models": entries, "providers": statuses}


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
    if provider == "openai":
        result = request_provider(provider, "/responses", {
            "model": model, "instructions": INSTRUCTIONS, "input": prompt,
            "max_output_tokens": 1000, "store": False,
        })
        blocks = [
            part for item in result.get("output", []) if item.get("type") == "message"
            for part in item.get("content", []) if part.get("type") == "output_text"
        ]
    elif provider == "anthropic":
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
