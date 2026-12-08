# Database: da Neon a Cloud SQL (Francoforte)

Obiettivo: spostare il PostgreSQL di produzione da Neon a **Cloud SQL for PostgreSQL** in
`europe-west3` (Francoforte), la stessa città delle funzioni Vercel (`fra1`). Prisma e il codice non
cambiano: cambia solo l'indirizzo del database. Neon resta intatto come copia di ritorno.

La copia la fa il workflow **«Migrazione database Cloud SQL»**
(`.github/workflows/db-migrazione-cloudsql.yml`), che legge i secret dell'environment GitHub
`database-produzione` e non mostra mai dati o indirizzi nel log.

## 1. Crea l'istanza (console Google Cloud, ~10 minuti)

Progetto `future-depth-516212-r2` → **SQL** → *Crea istanza* → **PostgreSQL**:

| Campo | Valore |
|---|---|
| Edizione | Enterprise |
| Preset | Sandbox / sviluppo (poi scegli la macchina sotto) |
| Versione | la **stessa di Neon** o più nuova (il workflow controlla e si ferma se è più vecchia) |
| ID istanza | `solco-db` |
| Password utente `postgres` | lunga e casuale (salvala in un gestore di password) |
| Regione | `europe-west3` (Francoforte), **zona singola** |
| Macchina | *Shared core* **1 vCPU, 1,7 GB** (`db-g1-small`, circa 25–30 $/mese) |
| Archiviazione | SSD 10 GB, aumento automatico attivo |
| Connessioni | **IP pubblico** attivo; reti autorizzate: `0.0.0.0/0` (le funzioni Vercel non hanno IP fissi) |
| Sicurezza | *Consenti solo connessioni SSL* (*SSL mode: ENCRYPTED_ONLY*) |
| Backup | automatici attivi, recupero point-in-time attivo |
| Protezione eliminazione | attiva |

Poi, nell'istanza → **Database** → *Crea database* → nome `solco`.

L'accesso aperto a tutti gli IP è protetto da SSL obbligatorio e dalla password: tienila lunga
(almeno 32 caratteri) e non metterla mai in chat o nel repository.

## 2. Secret su GitHub

Repository → Settings → Environments → **database-produzione** → *Add secret*:

```
CLOUDSQL_DATABASE_URL = postgresql://postgres:PASSWORD@IP_PUBBLICO:5432/solco?sslmode=require
```

(`IP_PUBBLICO` è nella pagina *Panoramica* dell'istanza; se la password ha caratteri speciali,
codificali in URL.) `DATABASE_URL_PRODUZIONE` (Neon, connessione **diretta**) c'è già.

## 3. Prova (di giorno, il sito non si ferma)

Actions → **Migrazione database Cloud SQL** → Run workflow → fase **prova**.

Copia tutto, confronta le righe tabella per tabella (tabella nel riepilogo del run) e controlla che lo
schema coincida con `prisma/schema`. Righe leggermente diverse sono normali: il sito intanto scrive su
Neon. Si può ripetere: ogni volta Cloud SQL viene svuotato e ricaricato.

## 4. Copia finale (di notte)

Run workflow → fase **finale**, conferma `PASSA A CLOUD SQL`. Il workflow:

1. mette Neon in **sola lettura** e chiude le connessioni aperte (da qui il sito non salva nulla);
2. copia, confronta (deve coincidere tutto, altrimenti si ferma) e controlla lo schema;
3. segna Cloud SQL come migrato: da quel momento il workflow non lo sovrascrive più.

## 5. Punta Vercel a Cloud SQL

Vercel → progetto `mr120712` → Settings → Environment Variables (ambiente **Production**):

- `DATABASE_URL` = `postgresql://postgres:PASSWORD@IP_PUBBLICO:5432/solco?sslmode=require&connection_limit=5`
- `DATABASE_URL_UNPOOLED` = lo stesso indirizzo senza `&connection_limit=5` (lo usa la build per lo schema)
- **elimina** `DATABASE_URL_POOLED` e `PRISMA_DATABASE_URL` se esistono e puntano a Neon (il codice li
  preferirebbe a `DATABASE_URL`)
- se l'integrazione Neon di Vercel gestisce queste variabili, scollegala per questo progetto (altrimenti
  le rimette)

Poi **Redeploy** della produzione. Da questo momento il sito scrive su Cloud SQL.

`connection_limit=5`: Cloud SQL non ha il pooler di Neon; ogni istanza delle funzioni tiene al massimo 5
connessioni (e le chiude dopo 5 secondi di inattività, `src/lib/db.ts`), così si resta sotto il limite
di `db-g1-small` (50).

## 6. Verifica

- `https://www.solcomusic.online/api/status` e la Home rispondono;
- accesso, ascolto (limite Free), un'azione che salva (es. un preferito);
- Cloud SQL → *Query insights*: connessioni attive ben sotto 50.

## Ritorno indietro

- **Prima del passo 5**: Run workflow → fase **ripristina-neon**. Neon torna scrivibile, nulla è perso.
- **Dopo il passo 5**: rimetti le variabili Vercel di Neon, Redeploy, poi **ripristina-neon**. I dati
  scritti nel frattempo su Cloud SQL non sono su Neon: vanno ricopiati a mano.

Neon si può chiudere dopo circa due settimane senza problemi.
