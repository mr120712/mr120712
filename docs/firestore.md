# Firestore (Firebase) accanto a Postgres

Postgres (Prisma) resta il database principale di Solco. Firestore serve per funzioni nuove o in
tempo reale (contatori live, presenze, chat…), solo lato server.

## Accesso senza chiavi

Stessa catena dello storage (`src/lib/storage/gcp-auth.server.ts`): token OIDC di Vercel →
Workload Identity (pool/provider `vercel`, solo team `solcomusic` e progetto `mr120712`) →
service account `solco-storage`, che ha `roles/datastore.user` con condizione IAM **solo** sul
database `solcodatmr12` del progetto `future-depth-516212-r2`.

Le regole di sicurezza di Firestore negano tutto ai browser (`allow read, write: if false`): il
service account le scavalca, i client no. Ogni accesso passa da una route `/api/*`.

## Variabili (Vercel, Production)

| Nome | Valore |
|---|---|
| `FIRESTORE_PROJECT_ID` | `future-depth-516212-r2` |
| `FIRESTORE_DATABASE` | `solcodatmr12` |
| `GCP_PROJECT_NUMBER`, `GCP_WIF_POOL`, `GCP_WIF_PROVIDER`, `GCP_SERVICE_ACCOUNT` | come per lo storage |

Senza queste variabili Firestore è semplicemente spento; il resto del sito non cambia.

## Uso nel codice

```ts
import { getDocument, setDocument, incrementFields, listDocuments, deleteDocument } from '@/lib/firestore/firestore.server';

await setDocument('stanze/abc', { titolo: 'Live', aperta: true, creata: new Date() }, { onlyIfMissing: true });
await incrementFields('contatori/ascolti', { totale: 1 });
const doc = await getDocument('stanze/abc'); // { id, data, updateTime } | null
```

Solo in file server (`import 'server-only'`). Percorsi validati (niente `..`, caratteri sicuri);
gli errori riportano solo codice/stato HTTP, mai il corpo.

## Verifica

`/admin/firestore` mostra quali variabili il server vede e scrive/rilegge `_solco/health`. Poiché
usa la stessa identità dello storage, un esito positivo conferma anche il collegamento
Vercel → Google Cloud.
