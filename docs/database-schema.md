# Schema del database: separato dal deploy

**Vercel non modifica mai il database.** La build esegue solo `next build` (il client Prisma viene generato dal `postinstall`)
(`vercel.json`). Un test (`tests/unit/vercel-build-db-safety.test.ts`) fallisce se qualcuno rimette
`db push` o `migrate` nella build.

Lo schema (`prisma/schema/*.prisma`) arriva al database di produzione solo dal workflow
**GitHub → Actions → «Schema database»**.

## Configurazione (una volta)

1. GitHub → Settings → **Environments → New environment** → `database-produzione`.
2. In **Required reviewers** aggiungi te stesso: ogni esecuzione sulla produzione aspetta il tuo OK.
3. Nello stesso environment, **Add secret** `DATABASE_URL_PRODUZIONE` = la connessione **diretta**
   (non pooled) di Neon, la stessa di `DATABASE_URL_UNPOOLED` su Vercel.

## Quando una modifica cambia lo schema

1. La PR che tocca `prisma/schema/**` esegue da sola il **collaudo**: applica lo schema due volte a
   un PostgreSQL 16 usa e getta e controlla che resti allineato. Nessun database reale.
2. **Prima del merge**: Actions → «Schema database» → Run workflow → `target = produzione`,
   `applica = false`. Il riepilogo mostra l'SQL esatto che verrebbe eseguito (o «già allineato»).
3. Se l'anteprima va bene: stesso workflow con `applica = true`. Prisma applica solo modifiche che
   non cancellano dati (mai `--accept-data-loss`); le altre vengono rifiutate e vanno fatte a mano
   con un backup.
4. Poi il merge: il deploy di Vercel parte senza toccare il database.

Ordine importante: nuove tabelle o colonne vanno applicate **prima** del deploy del codice che le
usa; rimozioni **dopo** il deploy del codice che non le usa più.

Le anteprime e lo sviluppo su Vercel non aprono connessioni ai vecchi database degli utenti
(`src/lib/admin/legacy-users.server.ts`).
