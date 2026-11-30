#!/usr/bin/env python3
"""Genera il refresh_token OAuth per l'API Google Ads.

ESEGUILO SUL TUO COMPUTER (serve un browser per il consenso Google).
Stampa il refresh_token da incollare in `google-ads.yaml`; non invia nulla a
terzi e non committa nulla.

--------------------------------------------------------------------------
PREREQUISITI (una volta sola)
--------------------------------------------------------------------------
1. Google Cloud Console -> API e servizi -> Credenziali -> "Crea credenziali"
   -> "ID client OAuth" -> tipo **App desktop**. Scarica il JSON: è il tuo
   `client_secret.json` (contiene client_id e client_secret).
2. Abilita "Google Ads API" nel progetto (API e servizi -> Libreria).
3. Installa la dipendenza di questo script (solo per generare il token):
       pip install google-auth-oauthlib

--------------------------------------------------------------------------
USO
--------------------------------------------------------------------------
    python scripts/generate_refresh_token.py --client-secrets client_secret.json

oppure passando i valori a mano:

    python scripts/generate_refresh_token.py \
        --client-id TUO_ID.apps.googleusercontent.com \
        --client-secret TUO_SECRET

Si aprirà il browser: accedi con l'account che gestisce il tuo Google Ads e
concedi l'accesso. Alla fine incolla il refresh_token nel file
`google-ads.yaml` (vedi google-ads.yaml.example).
"""

from __future__ import annotations

import argparse
import json
import sys

# adwords: API Google Ads. spreadsheets: il Foglio scritto dallo script Google Ads
# (ADS_DATA_SOURCE=sheet), che l'ads-engine legge e in cui mette le modifiche approvate.
SCOPES = [
    "https://www.googleapis.com/auth/adwords",
    "https://www.googleapis.com/auth/spreadsheets",
    # Gemini su Vertex AI (LLM_PROVIDER=vertex), fatturato al progetto Cloud.
    "https://www.googleapis.com/auth/cloud-platform",
]


def _load_flow(args):
    try:
        from google_auth_oauthlib.flow import InstalledAppFlow  # type: ignore
    except ImportError:
        sys.exit(
            "Manca la dipendenza. Installa con:\n    pip install google-auth-oauthlib"
        )

    if args.client_secrets:
        return InstalledAppFlow.from_client_secrets_file(args.client_secrets, scopes=SCOPES)

    if args.client_id and args.client_secret:
        client_config = {
            "installed": {
                "client_id": args.client_id,
                "client_secret": args.client_secret,
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
                "redirect_uris": ["http://localhost"],
            }
        }
        return InstalledAppFlow.from_client_config(client_config, scopes=SCOPES)

    sys.exit(
        "Fornisci --client-secrets client_secret.json OPPURE "
        "--client-id e --client-secret."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Genera il refresh_token per Google Ads.")
    parser.add_argument("--client-secrets", help="Percorso del client_secret.json scaricato.")
    parser.add_argument("--client-id", help="OAuth client_id (se non usi il file JSON).")
    parser.add_argument("--client-secret", help="OAuth client_secret (se non usi il file JSON).")
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Flusso senza apertura automatica del browser (stampa l'URL da aprire a mano).",
    )
    parser.add_argument(
        "--port", type=int, default=0, help="Porta locale per il redirect (0 = automatica)."
    )
    args = parser.parse_args()

    flow = _load_flow(args)

    # access_type=offline + prompt=consent => Google restituisce SEMPRE un
    # refresh_token (altrimenti lo dà solo al primissimo consenso).
    flow.run_local_server(
        port=args.port,
        prompt="consent",
        open_browser=not args.no_browser,
        authorization_prompt_message=(
            "Apri questo URL nel browser e accedi con l'account Google Ads:\n{url}"
        ),
        success_message="Autorizzazione completata: puoi chiudere questa scheda.",
    )

    creds = flow.credentials
    client_id = creds.client_id
    client_secret = creds.client_secret
    refresh_token = creds.refresh_token

    print("\n" + "=" * 70)
    print("REFRESH TOKEN OTTENUTO. Incolla questi valori in google-ads.yaml:")
    print("=" * 70)
    # Blocco pronto da incollare (manca solo il developer_token, dall'API Center).
    snippet = {
        "client_id": client_id,
        "client_secret": client_secret,
        "refresh_token": refresh_token,
    }
    for key, value in snippet.items():
        print(f"{key}: {value}")
    print("developer_token: <INCOLLA_IL_TUO_DEVELOPER_TOKEN>")
    print("use_proto_plus: true")
    print("=" * 70)
    print(
        "\nNon committare google-ads.yaml: è già in .gitignore.\n"
        "Suggerimento JSON (se preferisci): "
        + json.dumps(snippet)
    )


if __name__ == "__main__":
    main()
