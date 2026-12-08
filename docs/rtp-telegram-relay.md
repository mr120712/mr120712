# Relay privato per gli avvisi RTP demo

L'endpoint `/api/rtp/telegram` permette al monitor locale di inviare avvisi alla chat privata configurata usando il bot già presente in Solcomusic. Il token BotFather rimane nella variabile server `TELEGRAM_BOT_TOKEN` e non viene restituito al monitor.

## Configurazione server

| Variabile | Uso |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Token esistente del bot, custodito sul server |
| `RTP_TELEGRAM_RELAY_SECRET` | Segreto dedicato agli avvisi, almeno 32 caratteri casuali URL-safe |
| `RTP_TELEGRAM_CHAT_ID` | ID numerico positivo della sola chat privata destinataria |
| `RTP_TELEGRAM_EXPECTED_BOT_USERNAME` | Nome pubblico atteso del bot, senza `@` |

Configurare il segreto come sensibile nell'ambiente di produzione. Non commettere token, segreti o ID personali nei sorgenti. Il chiamante non può scegliere un destinatario diverso attraverso il corpo della richiesta.

## Verifica e invio

Entrambi i metodi richiedono `Authorization: Bearer <RTP_TELEGRAM_RELAY_SECRET>`. Il POST richiede anche un `Origin` ammesso dal guard `sameOrigin` dell'applicazione. Il monitor canonico usa l'origine `https://www.solcomusic.online`; non occorrono modifiche ai controlli CSRF esistenti.

`GET` effettua soltanto `getMe` e `getChat`, verificando identità del bot, eventuali alias attivi e tipo/ID della chat privata. Restituisce gli identificativi verificati e `read_only: true`. Non legge aggiornamenti, modifica webhook o invia messaggi.

`POST` accetta un oggetto JSON rigoroso con soli campi `mode`, `id`, `type`, `created_at` e `message`:

- `mode` deve essere `demo`.
- `id` deve contenere 64 caratteri esadecimali e identifica la correlazione del messaggio.
- `type` è uno degli eventi dichiarati in `src/lib/contracts/rtp-telegram.ts`.
- `created_at` è un timestamp ISO con fuso orario.
- `message` contiene fra 1 e 3.000 caratteri.

Il corpo è limitato a 16 KiB. Prima di ogni invio il server verifica nuovamente bot e chat. `CONNECTION_TEST` usa un testo fisso di prova; il testo fornito dal chiamante non viene inoltrato per quel tipo di evento. Gli altri avvisi sono messaggi di testo semplice, senza interpretazione HTML/Markdown.

## Consegna e idempotenza

Il server effettua un solo tentativo di `sendMessage`. **L'ID non costituisce una deduplica persistente sul server.** Il monitor deve mantenere un registro durevole e registrare il tentativo prima della POST. Il client fornito conserva la propria chiave originale; gli ID ML con prefisso vengono convertiti in hash soltanto per il trasporto.

Un timeout, una risposta illeggibile o una conferma ambigua successiva al tentativo produce `status: "uncertain"`: il messaggio potrebbe essere arrivato e il client non deve ripeterlo automaticamente. Soltanto un rifiuto esplicito Telegram 429 dell'invio, accompagnato da `status: "not_sent"` e `parameters.retry_after`, consente un nuovo tentativo dopo l'attesa indicata.

Le risposte non espongono token, URL della Bot API contenenti credenziali o errori grezzi. Il relay non modifica webhook, menu, schemi del database o impostazioni del bot. Non acquisisce esiti di gioco e non addestra modelli; queste funzioni appartengono al monitor locale e richiedono dati effettivi.

## Collaudo

```bash
npx vitest run tests/unit/rtp-telegram-route.test.ts
npx biome check src/app/api/rtp/telegram/route.ts src/lib/contracts/rtp-telegram.ts src/lib/business/rtp-telegram-relay.server.ts tests/unit/rtp-telegram-route.test.ts
```

I test usano risposte HTTP simulate e non contattano Telegram. Coprono origine, autenticazione, formato, destinatario fisso, identità del bot, modalità demo, sanitizzazione, GET senza invio, invio singolo, rifiuti e risposte incerte. La prova reale va eseguita soltanto nella chat privata scelta dall'utente, con una ricevuta locale che impedisca il doppio invio.
