# Spostare i file da Vercel Blob a Google Cloud Storage

Tutti i file di Solco (brani in evidenza con copertine e testi, `diritti.json`, `titoli.json`, MP3 del
bot, upload degli utenti, file dell'app iOS) passano da Vercel Blob a un bucket privato di Google Cloud
Storage. Il sito li legge con la sua chiave e li serve dalle sue rotte, come già fa oggi con i file
privati di Vercel Blob.

Il codice è in `src/lib/storage/`:

| File | A cosa serve |
|---|---|
| `gcs.server.ts` | client di Google Cloud Storage (API JSON, account di servizio, nessuna dipendenza) |
| `blob.server.ts` | lo storage del sito, con la stessa interfaccia di `@vercel/blob` e tre modalità |
| `migrate.server.ts` | la copia Vercel Blob → Google (comando segreto del bot `/archivio`) |

## 1. Chiave di Google Cloud (una volta)

1. Google Cloud Console → **IAM e amministrazione → Account di servizio → Crea account di servizio**
   (es. `solco-storage`). Nessun ruolo a livello di progetto.
2. **Cloud Storage → Bucket →** il bucket di Solco → **Autorizzazioni → Concedi l'accesso**: l'email
   dell'account di servizio con il ruolo **Storage Object Admin** (solo su questo bucket).
3. Il bucket resta **privato** (accesso pubblico impedito). Non serve CORS in questa fase.
4. Account di servizio → **Chiavi → Aggiungi chiave → JSON**: si scarica un file `.json`.
5. Vercel → progetto → **Settings → Environment Variables** (Production):
   - `GCS_BUCKET` = nome del bucket: `solco_bucket`
   - `GCS_SERVICE_ACCOUNT_JSON` = tutto il contenuto del file `.json` (o lo stesso in base64)
6. Ridistribuisci. Il file `.json` non va mai nel repository né in chat.

## 2. Copia (bot Telegram, solo owner in privato)

- `/archivio` — quanti file ci sono su Vercel Blob, quanti sono già su Google, quanti mancano.
- `/archivio copia` — copia un lotto (circa 90 secondi per volta, prima i file piccoli). Ripetilo
  finché non resta niente. Ogni file viene controllato (dimensione) e porta con sé l'etag che aveva su
  Vercel, così la cache delle trascrizioni dei testi resta valida. Non cancella niente da Vercel.

## 3. Passaggio (variabile `STORAGE_BACKEND` su Vercel)

| Valore | Cosa succede |
|---|---|
| *(vuota)* o `vercel` | come prima: solo Vercel Blob |
| `hybrid` | il sito **scrive su Google** e **legge da Google**, e da Vercel Blob solo ciò che non è ancora copiato. Lasciala così qualche giorno e controlla Home, ascolto, copertine, `/evidenza`, `/video` e `/scarica`. |
| `gcs` | solo Google Cloud Storage |

Senza `GCS_BUCKET` e `GCS_SERVICE_ACCOUNT_JSON` validi il sito resta su Vercel Blob qualunque sia il
valore.

## Limiti di questa fase

- I caricamenti **dal browser** (libreria pubblica, staging di audio.com, app iOS dall'admin) vanno
  ancora su Vercel Blob; in `hybrid` si leggono lo stesso. Passeranno a Google in una fase successiva
  (URL firmati), prima di poter spegnere Vercel Blob.
- I controlli che il sito fa ancora sugli indirizzi `*.blob.vercel-storage.com` (es. i link dei file
  pubblici) restano validi finché Vercel Blob esiste: vanno tolti nella stessa fase.
- Il comando `/scarica` del bot manda a Telegram il link diretto del file: per i file privati
  (Google o Vercel) Telegram non lo può aprire.
