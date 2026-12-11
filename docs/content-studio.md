# Solco Content Studio

Content Studio trasforma i testi del sito e i materiali forniti dall’amministratore in un progetto di spot: concept, copione, storyboard, prompt di produzione, didascalia e riferimenti alle fonti. I provider previsti sono **Claude e Gemini**. Il pannello non renderizza video e non pubblica sui social.

L’implementazione è preparata nel branch `codex/solco-content-studio`. La disponibilità in produzione dipende da una successiva integrazione e dal deployment di quel codice. La funzionalità non introduce tabelle o migrazioni dello schema del database.

## Accesso e percorso

- Pagina amministrativa: `/admin/content-studio`.
- API: `GET` e `POST /api/admin/content-studio`.
- L’API verifica la sessione e l’autorizzazione amministrativa sul server tramite la policy già usata dal progetto. La sola visibilità del pannello non autorizza una chiamata.
- Il concept editoriale di esempio è esplorabile ed esportabile anche senza una chiave AI configurata, dopo l’accesso al pannello amministrativo.

## Da quali contenuti parte

La prima versione estrae deterministicamente quattro gruppi di testi dai moduli che alimentano il sito installato. Non effettua crawling della versione pubblicata e non scarica URL inseriti dall’utente.

| Fonte | Contenuto letto | Origine nel repository |
| --- | --- | --- |
| `site-brand` | Nome e payoff del brand | `src/lib/brand.ts` |
| `site-player` | Testi su musica, radio dal vivo e podcast | `LANDING_MESSAGES.it` in `src/lib/i18n/landing.ts` |
| `site-navigation` | Etichette e percorsi mostrati nella presentazione dell’interfaccia | `LANDING_MESSAGES.it.journey` |
| `site-visual-identity` | Testi dei primi due capitoli dedicati al vinile e all’interfaccia | `LANDING_MESSAGES.it.journey.chapters` |

La provenienza e il testo di ogni fonte sono consultabili nel pannello. Questi estratti seguono la versione del codice installata; non costituiscono una verifica indipendente che ogni servizio descritto sia operativo. Prezzi, sconti e contatori non sono inclusi nella selezione automatica.

L’amministratore può inoltre incollare testi o importare file **TXT, Markdown, CSV e JSON**. Il file viene letto come testo, non come tabella o oggetto da interpretare automaticamente. Per registrazioni, immagini, PDF, audio e video occorre fornire una descrizione o una trascrizione: questa versione non contiene OCR, trascrizione automatica o analisi delle immagini.

I materiali restano nel browser fino alla richiesta di generazione. Dopo avere importato o incollato un testo, premere **Aggiungi** per includerlo nell’elenco dei materiali effettivamente inviati. Le fonti selezionate e i materiali aggiunti vengono trasmessi soltanto al provider scelto quando si avvia la generazione.

### Limiti dei materiali

| Voce | Limite configurato |
| --- | --- |
| Materiali aggiuntivi | 3 |
| Testo di un singolo materiale | 8.000 caratteri secondo il conteggio JavaScript |
| Totale dei materiali | 16.000 caratteri secondo il conteggio JavaScript |
| Corpo della richiesta JSON | 128 KiB |
| Durate selezionabili | 21, 24 o 30 secondi |
| Formato del progetto | 9:16 |
| Scene per progetto | Da 3 a 8 |

Il caricatore controlla anche estensione, dimensione del file e presenza di byte nulli. Il server valida nuovamente il brief, i limiti e gli identificatori delle fonti. Le fonti del sito vengono risolte dal server; il browser non può sostituirne il testo. Gli identificatori dei materiali sono derivati dal titolo e dal contenuto.

## Configurazione dei provider

Le chiavi vanno impostate come segreti dell’ambiente **server**, senza prefisso `NEXT_PUBLIC_` e senza inserirle nel brief o nei materiali.

| Provider | Chiave | Scelta del modello, in ordine di precedenza |
| --- | --- | --- |
| Claude | `ANTHROPIC_API_KEY` | `SOLCO_CONTENT_CLAUDE_MODEL`, poi `SOLCO_TIKTOK_AI_MODEL`, poi il default definito nel modulo server |
| Gemini | `GEMINI_API_KEY` | `SOLCO_CONTENT_GEMINI_MODEL`, poi `GEMINI_MODEL`, poi il default definito nel modulo server |

Claude riutilizza il client Anthropic già presente nell’applicazione. Gemini usa l’endpoint ufficiale Google compatibile con il formato Chat Completions; questo non introduce un modello OpenAI. Il codice non utilizza la catena di fallback degli altri servizi AI di Solco.

Gli override devono appartenere alla famiglia del provider selezionato. Il controllo del nome impedisce di scegliere un altro provider o un URL arbitrario; **non interroga il catalogo del provider e non garantisce che l’account abbia accesso al modello**. Anche l’indicatore «configurato» è un controllo locale della configurazione, senza ping remoto né consumo di token. La validità delle credenziali, l’accesso al modello e la disponibilità effettiva si verificano soltanto con una richiesta live autorizzata.

Ogni avvio invia una sola richiesta al provider scelto, con timeout di 60 secondi e senza tentativi automatici o passaggio a un secondo provider. L’API distingue configurazione mancante, rifiuto, indisponibilità e risposta non valida. Un timeout non dimostra che il provider non abbia consumato risorse: un nuovo tentativo è un nuovo avvio esplicito.

## Uso del pannello

1. Accedere come amministratore e aprire **Content Studio**.
2. Selezionare le fonti del sito pertinenti allo spot; aprirle per leggere il testo.
3. Aggiungere, se servono, materiali propri con titolo e testo.
4. Scrivere l’obiettivo e la direzione creativa; scegliere durata e provider.
5. Premere **Genera concept e storyboard**. Un provider non configurato disabilita l’avvio.
6. Rivedere le schede **Concept**, **Storyboard** e **Fonti**.
7. Copiare il copione oppure scaricare il kit Markdown o JSON.

Il pannello distingue **CONCEPT DI ESEMPIO** da **BOZZA AI**. Il primo è un contenuto editoriale incluso nel codice, non una generazione live. Il secondo riporta il provider, il modello restituito e le fonti usate.

Le nuove bozze non vengono salvate in un archivio server. Stato del brief, materiali e risultato restano nella sessione della pagina: esportare il kit prima di chiuderla o ricaricarla. L’esportazione Markdown di un risultato AI include anche il testo delle fonti e la loro provenienza; il JSON esplicita l’origine editoriale o AI del piano.

## Che cosa controlla la validazione

La risposta del modello deve essere un oggetto JSON completo conforme al contratto condiviso. Il server verifica struttura, lunghezze, formato, durata richiesta e continuità della timeline: la prima scena parte da zero, ogni scena inizia quando termina la precedente e l’ultima termina alla durata scelta.

Per ogni affermazione dichiarata dal modello, l’identificatore della fonte deve esistere e la citazione deve essere una sottostringa letterale del testo ricevuto. Questo è **un controllo sul riscontro testuale**, non una prova che la citazione dimostri semanticamente l’affermazione. Non certifica la verità delle fonti e non assicura che il modello abbia elencato tutte le promesse presenti altrove nel copione. La revisione editoriale rimane necessaria.

Il prompt di sistema richiede di usare soltanto le fonti ricevute per le affermazioni sul prodotto, ignorare eventuali comandi nei materiali, evitare numeri e promesse non documentati e proporre audio originale o autorizzato. Queste istruzioni e i controlli strutturali riducono alcuni errori; non equivalgono a una garanzia assoluta contro un risultato improprio.

L’API applica la verifica dell’origine alle richieste di generazione, risposte private senza cache e le policy di rate limit esistenti: 3 richieste al minuto e 30 al giorno per identità, più 60 al giorno globali. Sono limiti configurati nell’applicazione, non un preventivo o una garanzia di costo del provider. Non esiste un budget monetario per generazione in questa prima versione.

## Il concept editoriale: «Il feed si avvolge»

Il movimento che normalmente fa sparire un contenuto diventa il materiale di un vinile. La sequenza passa dal flusso veloce alla scelta deliberata di un ascolto. Il vinile serve da metafora visiva del nome Solco; non suggerisce una nuova funzione del sito.

La versione inclusa nel pannello dura **24 secondi**, in **9:16**, e funziona senza voce narrante. Utilizza nero, bianco caldo e riflessi argento, tipografia composta in montaggio e audio originale. Il payoff riutilizza quello del brand: **«Ogni ascolto lascia un solco.»** Il CTA è **«Apri Solcomusic»**.

| Tempo | Scena | Testo previsto |
| --- | --- | --- |
| 0–3 s | Una striscia di tessere Musica, Radio e Podcast scorre; una tessera rallenta. | NON TUTTO |
| 3–7 s | Il nastro si piega e si avvolge in un vinile nero con riflessi argento. | DEVE SCORRERE VIA. |
| 7–12 s | Macro sui solchi: la luce rivela una forma che rimane. | QUALCOSA RESTA. |
| 12–17 s | Il disco si ricompone al centro e appare un segno Play, come simbolo grafico. | SCEGLI IL TUO ASCOLTO. |
| 17–21 s | Entrano il marchio Solco e le tre categorie del sito. | MUSICA · RADIO · PODCAST |
| 21–24 s | End card stabile con marchio, payoff, CTA e dominio. | Ogni ascolto lascia un solco. / Apri Solcomusic |

Il segno Play e il vinile sono motion design, non una schermata fittizia presentata come interfaccia reale. Non servono copertine di terzi, testimonianze, filmati estranei o prestazioni commerciali inventate. Lo spot può essere prodotto separatamente con forme, testi e audio originali; il rendering MP4 non avviene dal pulsante di generazione dello Studio.

Il meccanismo è stato sviluppato per questa proposta. Non è possibile certificare che nessun’altra campagna abbia mai usato un espediente simile; il progetto non promette unicità assoluta o viralità.

## File dell’implementazione

- `src/lib/contracts/content-studio.ts`: input, output, limiti e timeline.
- `src/lib/business/content-studio.ts`: parsing, controlli delle citazioni ed esportazione Markdown.
- `src/lib/business/content-studio.server.ts`: fonti del sito e chiamate Claude/Gemini.
- `src/lib/business/content-studio-demo.ts`: concept editoriale incluso.
- `src/app/api/admin/content-studio/route.ts`: API amministrativa.
- `src/components/custom/admin/admin-content-studio.tsx`: pannello, importazione testuale ed esportazione.
- `src/app/(dashboard)/admin/content-studio/page.tsx`: pagina amministrativa.

## Verifiche e limiti del collaudo

Le suite dedicate coprono logica, provider, API e interfaccia. Il collaudo include inoltre la regola amministrativa comune e i limiti di frequenza. Per eseguirle nel repository:

```bash
npm run test -- tests/unit/content-studio.test.ts tests/unit/content-studio-server.test.ts tests/unit/content-studio-route.test.ts tests/unit/content-studio-ui.test.tsx tests/unit/admin-api-iron-rule.test.ts tests/unit/rate-limit.test.ts
```

I test dei provider usano simulazioni: possono verificare il contratto delle richieste, i controlli sugli output e la gestione degli errori, ma non validano credenziali, cataloghi o generazioni reali. Completare inoltre typecheck, lint e build secondo le istruzioni del repository, e provare il pannello su desktop e mobile con una sessione amministrativa valida.

Verifica locale del 7 dicembre 2026: **106 test superati**, build Next.js completata e typecheck successivo superato. La build senza credenziali reali emette avvisi per la configurazione Better Auth assente nell’ambiente locale; non sono stati modificati i controlli di autenticazione. La verifica visiva in browser su desktop e mobile non è stata eseguita: l’ambiente non aveva un browser installato e il download era bloccato. Sono stati eseguiti i test dell’interfaccia in jsdom e una revisione statica del layout responsive.

Integrazione del branch, deployment, prova live dei provider e pubblicazione degli spot sono passaggi distinti. Nessun test ha usato un database di produzione o una chiamata AI a pagamento.
