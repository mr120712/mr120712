# ads-engine — consulente Google Ads per solcomusic.online

Servizio Python (FastAPI) che usa **Gemini** per **analizzare e proporre**
ottimizzazioni di campagna Google Ads. L'operatore resta sempre in mezzo:
il motore non applica nulla all'account senza approvazione esplicita.

> È un servizio a sé, dentro il repo Solco ma indipendente dall'app Next.js.

## Cosa fa (e cosa NON fa)

Nove agenti consulenti lavorano in parallelo su un contesto che include le
**metriche reali** degli ultimi 7 giorni (lette da Google Ads) e il testo del
sito:

| Agente | Compito |
|---|---|
| strategist | strategia e priorità di budget |
| site_analyst | USP, pubblico, angoli di vendita dal sito |
| keyword_miner | keyword ad alto intento (exact/phrase/broad) |
| competitor_analyst | gap e nicchie a basso CPC |
| copywriter_rsa | annunci RSA (titoli ≤30, descrizioni ≤90 — validati nel codice) |
| audience_profiler | segmenti In-Market/Affinity, fasce orarie |
| bid_quant | consigli di offerta **solo** su metriche reali |
| negative_guardian | query dispersive da escludere |
| landing_cro | allineamento keyword ↔ pagine |

**NON** fa (per scelta di sicurezza, diverso dallo script originale):

- ❌ **nessun codice auto-generato eseguito a runtime** (niente backdoor RCE);
- ❌ **nessuna spesa/modifica automatica**: niente loop autonomo di 7 giorni;
- ❌ **nessun punteggio di accuratezza finto**: si mostrano solo metriche reali,
  o «non connesso»;
- le **offerte** non vengono mai applicate automaticamente: restano consigli.

## Modello di sicurezza (doppia guardia)

Una modifica raggiunge l'account **solo se** valgono entrambe:

1. l'operatore ha **approvato** quegli specifici elementi (`/approve`);
2. `GOOGLE_ADS_APPLY_ENABLED=true` **e** le credenziali sono valide.

Altrimenti l'apply è un **dry-run**: mostra cosa farebbe, senza toccare nulla.

## Flusso

```
POST /analyze                    → crea una PROPOSTA (non applica nulla)
GET  /proposals                  → elenco
GET  /proposals/{id}             → dettaglio
POST /proposals/{id}/approve     → scegli COSA approvare (indici per categoria)
POST /proposals/{id}/apply       → applica SOLO gli approvati (dry-run se non abilitato)
POST /proposals/{id}/discard     → scarta
GET  /health                     → stato (LLM/Ads/apply configurati?)
```

## Avvio con un comando (Docker)

```bash
cd ads-engine
cp .env.example .env                          # poi riempi GEMINI_API_KEY ecc. (mai committarli)
cp google-ads.yaml.example google-ads.yaml    # serve a compose; per sola analisi LLM puoi
                                              # commentare la riga del volume nel compose
docker compose up --build                     # oppure: make up
```

Poi apri **http://localhost:8000** — la console operatore.

## Avvio locale (senza Docker)

```bash
cd ads-engine
make setup            # crea .venv e installa requirements
cp .env.example .env  # riempi i valori
make dev              # uvicorn con reload su :8000
```

## Console web

- **http://localhost:8000** — console: crea un'analisi, sfoglia le proposte,
  spunta gli elementi, **approva**, poi **applica** (dry-run finché non abiliti
  l'apply). In alto vedi se LLM/Google Ads/apply sono configurati.
- **http://localhost:8000/docs** — API interattiva (OpenAPI).

## Chiavi e segreti

Niente chiavi nel codice o in chat. Tutto da variabili d'ambiente / file ignorati:

- `GEMINI_API_KEY` — da https://aistudio.google.com/app/apikey (in `.env`)
- `GOOGLE_ADS_CUSTOMER_ID` — ID account (10 cifre) (in `.env`)
- `google-ads.yaml` — developer token + OAuth (file ignorato da git)

`.env`, `.env.*` (tranne `.env.example`), `google-ads.yaml` e `data/` sono in
`.gitignore`: non finiscono mai nel repo.

## Collegare Google Ads (refresh token)

Per leggere le metriche reali dall'account serve `google-ads.yaml` con:
`developer_token`, `client_id`, `client_secret`, `refresh_token`.

- **developer_token**: Google Ads → Strumenti → **API Center**.
- **client_id / client_secret**: Google Cloud Console → Credenziali → **ID client
  OAuth → App desktop** (scarica `client_secret.json`).
- **refresh_token**: generalo **sul tuo computer** (serve il browser):

  ```bash
  pip install google-auth-oauthlib
  python scripts/generate_refresh_token.py --client-secrets client_secret.json
  ```

  Accedi con l'account che gestisce Google Ads, concedi l'accesso, poi incolla i
  valori stampati in `google-ads.yaml` (aggiungendo il `developer_token`).

`google-ads.yaml` è in `.gitignore`: non finisce mai nel repo.

**Account manager (MCC).** Se `GOOGLE_ADS_CUSTOMER_ID` è un manager, il motore
legge gli account cliente attivi collegati, somma le metriche e mostra il
dettaglio per account (un account illeggibile viene segnalato, non blocca gli
altri). Un manager non ha campagne proprie: le campagne stanno negli account
cliente.

## Senza accesso all'API: script Google Ads + Foglio

Se Google non approva l'accesso Basic/Explorer al progetto Cloud, imposta
`ADS_DATA_SOURCE=sheet`: i dati arrivano da un Foglio Google scritto da uno
script che gira dentro Google Ads, e le modifiche approvate le applica un
secondo script (prima in Anteprima). Istruzioni: [google-ads-scripts/README.md](google-ads-scripts/README.md).

## Gemini con i crediti Google Cloud (Vertex AI)

Con `LLM_PROVIDER=vertex` gli agenti usano Gemini tramite **Vertex AI** nel
progetto `VERTEX_PROJECT`: il costo viene scalato dai crediti/fatturazione di
Google Cloud invece che dal credito prepagato di AI Studio. Serve:
- l'**API Vertex AI** abilitata e la **fatturazione** collegata al progetto;
- un refresh token con lo scope `cloud-platform` (lo chiede già
  `scripts/generate_refresh_token.py`), in `google-ads.yaml`.

## Test

```bash
. .venv/bin/activate
python -m pytest tests/ -q
```

I test coprono la logica pura (validazione RSA, costruzione proposta, dedup,
dry-run dell'apply) senza rete né account reale.
