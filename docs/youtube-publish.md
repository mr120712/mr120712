# Pubblicazione automatica su YouTube

Metti un video nella cartella `youtube/da-pubblicare/` del bucket `solco_bucket` (Google Cloud
Storage). Entro un'ora (o subito, avviando il workflow a mano) l'automazione:

1. fa scrivere a **Claude** titolo, descrizione e tag in italiano, partendo dal **nome del file** e,
   se c'è, da una **nota**: un file di testo con lo stesso nome (es. `Concerto live.txt` accanto a
   `Concerto live.mp4`) dove scrivi artista, crediti, link, di cosa parla il video;
2. carica il video sul tuo canale YouTube come **pubblico**, categoria Musica, lingua italiana;
3. sposta video e nota in `youtube/pubblicati/` e scrive lì `Concerto live.json` con l'id e il link
   YouTube e i testi usati (così un video non viene mai caricato due volte).

Il riepilogo di ogni giro è in GitHub → **Actions → «Pubblica su YouTube»**. Se un caricamento non
riesce, il workflow risulta fallito (GitHub ti manda un'email) e il video resta in
`da-pubblicare/` per il giro successivo.

Codice: `scripts/youtube/publish.ts` (automazione), `scripts/youtube/authorize.ts` (autorizzazione
una tantum), `.github/workflows/youtube-publish.yml` (ogni ora, minuto 17).

## Configurazione (una volta)

### 1. Progetto Google e API di YouTube

1. [Google Cloud Console](https://console.cloud.google.com/) → lo stesso progetto del bucket →
   **API e servizi → Libreria** → attiva **YouTube Data API v3**.
2. **API e servizi → Schermata consenso OAuth**: tipo «Esterno», nome app (es. «Solco YouTube»),
   la tua email; tra gli **utenti di test** aggiungi l'account Google del canale.
3. **API e servizi → Credenziali → Crea credenziali → ID client OAuth → App desktop**. Copia
   **ID client** e **Segreto client**.

### 2. Autorizza il tuo canale (sul tuo computer)

```bash
git clone https://github.com/mr120712/mr120712 && cd mr120712
YOUTUBE_CLIENT_ID=... YOUTUBE_CLIENT_SECRET=... node scripts/youtube/authorize.ts
```

Apri il link che compare, accedi con l'account del canale e consenti «Gestire i video YouTube»
(solo caricamento). Il terminale stampa il **refresh token**.

> Con la schermata di consenso in modalità **Test**, Google fa scadere il refresh token dopo
> 7 giorni. Per un token che dura, pubblica l'app (**Schermata consenso → Pubblica app**); per uso
> personale con un solo account non serve la verifica di Google.

### 3. Secret su GitHub

GitHub → repository → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Valore |
|---|---|
| `GCS_BUCKET` | `solco_bucket` |
| `GCS_SERVICE_ACCOUNT_JSON` | la chiave JSON dell'account di servizio (la stessa messa su Vercel) |
| `YOUTUBE_CLIENT_ID` | ID client del passo 1 |
| `YOUTUBE_CLIENT_SECRET` | Segreto client del passo 1 |
| `YOUTUBE_REFRESH_TOKEN` | il token del passo 2 |
| `ANTHROPIC_API_KEY` | la chiave Anthropic (senza: titoli presi dal nome del file) |

Facoltativa, in **Variables**: `YOUTUBE_PRIVACY` = `public` (predefinita), `unlisted` o `private`.

### 4. Prova

Carica un video breve in `youtube/da-pubblicare/` (Cloud Console → Bucket → solco_bucket → crea la
cartella e carica), poi GitHub → Actions → «Pubblica su YouTube» → **Run workflow**.

## Limiti da sapere

- **Progetti API non verificati: video privati.** Google mette **privati** i video caricati con un
  progetto API che non ha superato l'«audit» di YouTube (progetti creati dopo luglio 2020), anche se
  l'automazione chiede «pubblico». Il riepilogo lo segnala. Per i video pubblici chiedi l'audit
  gratuito: [modulo YouTube API Services](https://support.google.com/youtube/contact/yt_api_form);
  intanto puoi renderli pubblici a mano da YouTube Studio.
- **Quota:** ogni caricamento costa 1600 unità su 10 000 al giorno, quindi circa 6 video al giorno.
  L'automazione ne carica al massimo 3 per giro.
- **Diritti:** pubblica solo video tuoi o di cui hai i diritti, musica compresa: YouTube può
  bloccarli o dare un avvertimento sul copyright al canale.
- La miniatura la sceglie YouTube; si cambia da YouTube Studio.
