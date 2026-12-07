# Webhook dei pagamenti (Stripe e PayPal)

Con i webhook, Solco sa subito di pagamenti, rinnovi, disdette, pagamenti falliti e rimborsi,
anche se l'utente non torna sul sito. Ogni evento è verificato (firma Stripe, API di verifica
PayPal) ed è solo un innesco: Solco rilegge l'abbonamento da Stripe o PayPal e salva quello stato.
Senza la configurazione qui sotto tutto continua a funzionare come prima (conferma al ritorno dal
pagamento e riverifica oraria); le route rispondono 503.

## Stripe

1. Dashboard Stripe → **Developers → Webhooks → Add endpoint**.
2. URL: `https://www.solcomusic.online/api/subscriptions/stripe/webhook`
3. Eventi:
   `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`,
   `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`.
4. Copia il **Signing secret** (`whsec_…`) nella variabile Vercel `STRIPE_WEBHOOK_SECRET` e
   ridistribuisci.

Rimborso: per togliere anche l'accesso, nel Dashboard rimborsa **e annulla** l'abbonamento; il
webhook aggiorna Solco subito.

## PayPal

1. developer.paypal.com → **Apps & Credentials** → la tua app (live) → **Webhooks → Add Webhook**.
2. URL: `https://www.solcomusic.online/api/subscriptions/paypal/webhook`
3. Eventi: tutti i `Billing subscription …` e `Payment sale completed / refunded / reversed`.
4. Copia il **Webhook ID** nella variabile Vercel `PAYPAL_WEBHOOK_ID` e ridistribuisci.

## Regole di accesso

- **Stripe `past_due`** (rinnovo non pagato, Stripe ritenta): Premium resta per 7 giorni
  dall'inizio del nuovo periodo, poi si chiude finché il pagamento non va a buon fine.
- **PayPal `APPROVED`** (approvato, primo pagamento non ancora incassato): al massimo 24 ore.
- **PayPal `ACTIVE`** con il prossimo addebito passato da oltre 7 giorni: chiuso (rinnovo non
  incassato o PayPal non verificabile).
- **PayPal `CANCELLED`**: Premium fino alla fine del periodo già pagato.
- **PayPal `SUSPENDED`** (pagamenti falliti): chiuso.

Le richieste che creano checkout e abbonamenti portano una chiave di idempotenza
(`Idempotency-Key` per Stripe, `PayPal-Request-Id` per PayPal): un doppio clic non crea due
pagamenti.
