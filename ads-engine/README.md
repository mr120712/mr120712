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

## Installazione

```bash
cd ads-engine
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt

cp .env.example .env            # poi riempi i valori (NON committarli)
cp google-ads.yaml.example google-ads.yaml   # credenziali OAuth Google Ads

uvicorn main:app --reload --port 8000
```

Apri http://localhost:8000/docs per la UI interattiva.

## Chiavi e segreti

Niente chiavi nel codice o in chat. Tutto da variabili d'ambiente / file ignorati:

- `GEMINI_API_KEY` — da https://aistudio.google.com/app/apikey (in `.env`)
- `GOOGLE_ADS_CUSTOMER_ID` — ID account (10 cifre) (in `.env`)
- `google-ads.yaml` — developer token + OAuth (file ignorato da git)

`.env`, `.env.*` (tranne `.env.example`), `google-ads.yaml` e `data/` sono in
`.gitignore`: non finiscono mai nel repo.

## Test

```bash
. .venv/bin/activate
python -m pytest tests/ -q
```

I test coprono la logica pura (validazione RSA, costruzione proposta, dedup,
dry-run dell'apply) senza rete né account reale.
