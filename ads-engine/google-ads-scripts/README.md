# Script Google Ads per Solco

Alternativa all'API Google Ads quando il progetto Cloud **non ha l'accesso
Basic/Explorer**. Gli script girano *dentro* Google Ads, quindi non serve
nessun developer token approvato.

```
Google Ads ──solco-export.js──▶ Foglio Google ◀──▶ ads-engine (agenti + approvazione)
     ▲                                │
     └────────solco-apply.js──────────┘  (scheda "approvate")
```

| Script | Cosa fa | Modifica l'account? |
|---|---|---|
| `solco-export.js` | Scrive nel Foglio metriche 7 giorni, struttura, keyword e termini di ricerca di tutti gli account del manager | **No** |
| `solco-apply.js` | Applica le righe `DA_APPLICARE` della scheda "approvate": keyword, keyword escluse (campagna), annunci RSA | **Sì**, solo quelle righe; mai budget, offerte o stati |

## Installazione (una volta)

1. **Crea un Foglio Google** vuoto (es. "Solco – Google Ads") e copia l'URL.
2. Nel **manager** Google Ads → *Strumenti → Azioni collettive → Script* → **+**:
   - incolla `solco-export.js`, imposta `SHEET_URL`, **Autorizza**, poi **Anteprima**
     per verificare: nel Foglio compaiono le schede `meta`, `accounts`,
     `ad_groups`, `keywords`, `search_terms`, `approvate`;
   - **Programmazione: ogni giorno** (es. alle 6:00).
3. Crea un secondo script con `solco-apply.js` e lo stesso `SHEET_URL`.
   **Non programmarlo**: lo lanci a mano dopo aver approvato.

## Configurazione dell'ads-engine

In `ads-engine/.env`:
```
ADS_DATA_SOURCE=sheet
GOOGLE_ADS_SHEET_ID=<URL o ID del Foglio>
```

L'ads-engine legge il Foglio con l'API Google Sheets usando le stesse
credenziali OAuth di `google-ads.yaml`. Servono:
- l'**API Google Sheets** abilitata nel progetto Cloud;
- un refresh token con lo scope `spreadsheets` (lo script
  `scripts/generate_refresh_token.py` lo chiede già);
- che l'account Google che autorizza possa **modificare** il Foglio.

## Flusso di lavoro

1. `solco-export` aggiorna il Foglio (ogni giorno, automatico).
2. Console ads-engine → **Nuova analisi**: gli agenti vedono metriche, struttura
   dei gruppi e termini di ricerca reali, e indicano dove inserire ogni modifica.
   Le destinazioni inventate (campagne o gruppi che non esistono) vengono scartate.
3. Spunta gli elementi → **Approva** → **Applica approvati**: le righe finiscono
   nella scheda `approvate` con stato `DA_APPLICARE`. Nulla cambia ancora in Google Ads.
4. In Google Ads apri `solco-apply` → **Anteprima**: la colonna `esito` mostra
   `ANTEPRIMA: verrebbe aggiunta …`; lo stato resta `DA_APPLICARE`.
5. Se è tutto giusto → **Esegui**: lo stato diventa `APPLICATA` (o `ERRORE` con il motivo).

Puoi anche modificare o cancellare a mano le righe della scheda `approvate`
prima di eseguire: lo script applica solo ciò che trova con stato `DA_APPLICARE`.

## Test

```bash
node --test google-ads-scripts/solco-apply.test.js
```
