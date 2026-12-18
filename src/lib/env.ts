// @polsia:shared — edit only through declared slots. Code installed by polsia/template-next@0.3.0.
//
// Typed env via @t3-oss/env-nextjs.
//
// Modules contribute env vars via their manifest `contributions` block.
// The installer regenerates this file's slots between the markers below.
// Hand-editing outside those slots is rejected by the ownership validator.
//
// The `no-secrets-in-client-bundle` validator scans the build output and rejects
// the install if any non-NEXT_PUBLIC_ env name appears in client chunks.

import { createEnv } from '@t3-oss/env-nextjs';
import { z } from 'zod';

export const env = createEnv({
  server: {
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    // D24: Prisma is the framework-native DB client. DATABASE_URL is
    // injected by Polsia at deploy time (D23). The actual Postgres is
    // provisioned by a separate Polsia service; this module ships the
    // client only.
    DATABASE_URL: z.string().url(),
    // @polsia:slot env_vars_server start
    // Modules append additional server-side env vars here at install time.
    // @polsia:contrib email start
    POLSIA_EMAIL_PROXY_URL: z.string().url(),
    POLSIA_COMPANY_EMAIL: z.string().optional(),
    // @polsia:contrib email end
    // @polsia:contrib better-auth start
    BETTER_AUTH_SECRET: z.string().min(1),
    BETTER_AUTH_URL: z.string().url(),
    BETTER_AUTH_TRUSTED_ORIGINS: z.string().optional(),
    POLSIA_OWNER_EMAIL: z.string().optional(),
    POLSIA_GOOGLE_SIGNIN_CLIENT_ID: z.string().min(1).optional(),
    POLSIA_API_BASE_URL: z.string().url().default('https://polsia.com'),
    POLSIA_API_KEY: z.string().min(1).optional(),
    GOOGLE_SIGNIN_CLIENT_SECRET: z.string().min(1).optional(),
    // @polsia:contrib better-auth end
    // @polsia:contrib web-search start
    // @polsia:contrib web-search end
    // @polsia:contrib ai start
    POLSIA_AI_BASE_URL: z.string().url().default('https://polsia.com/ai/openai/v1'),
    POLSIA_API_TOKEN: z.string().min(1).optional(),
    // @polsia:contrib ai end
    // @polsia:contrib stripe-billing start
    // @polsia:contrib stripe-billing end
    // @polsia:contrib file-upload start
    POLSIA_R2_BASE_URL: z.string().url().optional(),
    // @polsia:contrib file-upload end
    // Vercel Blob: storage pubblico per i brani caricati dagli utenti (libreria pubblica).
    // Opzionale: senza, la funzione di caricamento è disattivata (mostra "non configurato").
    BLOB_READ_WRITE_TOKEN: z.string().min(1).optional(),
    // Google Cloud Storage al posto di Vercel Blob (src/lib/storage/). Accesso senza chiavi: token
    // OIDC di Vercel → Workload Identity (GCP_WIF_*) → service account con accesso al solo bucket.
    // STORAGE_DRIVER=gcs attiva GCS; assente o "blob" = Vercel Blob come prima.
    STORAGE_DRIVER: z.enum(['blob', 'gcs']).optional(),
    GCS_BUCKET: z.string().min(3).max(222).optional(),
    GCP_PROJECT_NUMBER: z
      .string()
      .regex(/^\d{6,20}$/)
      .optional(),
    GCP_WIF_POOL: z.string().min(4).max(32).optional(),
    GCP_WIF_PROVIDER: z.string().min(4).max(32).optional(),
    GCP_SERVICE_ACCOUNT: z.string().email().optional(),
    // Firestore (Firebase) accanto a Postgres (src/lib/firestore/): stesso accesso senza chiavi delle
    // GCP_* qui sopra. FIRESTORE_DATABASE assente = "(default)".
    FIRESTORE_PROJECT_ID: z
      .string()
      .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/)
      .optional(),
    FIRESTORE_DATABASE: z
      .string()
      .regex(/^(\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/)
      .optional(),
    // Bot Telegram per i codici di invito (collega l'account e consegna il codice referral).
    // Opzionali: senza, il bot è disattivato (il pulsante "Ricevi su Telegram" non compare e il
    // webhook non risponde). TELEGRAM_BOT_TOKEN è il token di BotFather; TELEGRAM_WEBHOOK_SECRET è
    // il secret che Telegram rimanda nell'header X-Telegram-Bot-Api-Secret-Token.
    TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
    TELEGRAM_WEBHOOK_SECRET: z.string().min(1).optional(),
    // Dove pubblicare gli annunci di aggiornamento build (es. "@solcomusic" o l'id numerico del
    // canale). Il bot dev'essere amministratore del canale. Senza, gli annunci sono disattivati.
    TELEGRAM_CHANNEL_CHAT_ID: z.string().min(1).optional(),
    // ID del team Apple Developer (10 caratteri): accende /.well-known/apple-app-site-association,
    // il file con cui l'app iOS si collega al sito (link universali e credenziali condivise).
    // Opzionale: senza, la route risponde 404 e l'app resta scollegata dal dominio.
    APPLE_TEAM_ID: z
      .string()
      .regex(/^[A-Z0-9]{10}$/)
      .optional(),
    // @polsia:slot env_vars_server end
  },

  client: {
    NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
    // Base for @/lib/api-client + proxy.ts connect-src. Default-empty
    // (unset) means same-origin `/api`; set only for an external API origin.
    NEXT_PUBLIC_API_URL: z.string().url().optional(),
    // @polsia:slot env_vars_client start
    // Modules append NEXT_PUBLIC_* env vars here at install time.
    // @polsia:contrib better-auth start
    NEXT_PUBLIC_POLSIA_GOOGLE_SIGNIN: z.string().optional(),
    NEXT_PUBLIC_GOOGLE_SIGNIN_CLIENT_ID: z.string().min(1).optional(),
    // @polsia:contrib better-auth end
    // Username del bot Telegram (senza @), per costruire il deep-link t.me/<username>?start=<token>.
    // Il pulsante "Ricevi il codice su Telegram" compare solo se è impostato.
    NEXT_PUBLIC_TELEGRAM_BOT_USERNAME: z.string().optional(),
    // @polsia:slot env_vars_client end
  },

  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    // @polsia:slot env_runtime start
    // Modules append runtime-env entries here at install time.
    // @polsia:contrib email start
    POLSIA_EMAIL_PROXY_URL: process.env.POLSIA_EMAIL_PROXY_URL,
    POLSIA_COMPANY_EMAIL: process.env.POLSIA_COMPANY_EMAIL,
    // @polsia:contrib email end
    // @polsia:contrib better-auth start
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    BETTER_AUTH_TRUSTED_ORIGINS: process.env.BETTER_AUTH_TRUSTED_ORIGINS,
    POLSIA_OWNER_EMAIL: process.env.POLSIA_OWNER_EMAIL,
    POLSIA_GOOGLE_SIGNIN_CLIENT_ID: process.env.POLSIA_GOOGLE_SIGNIN_CLIENT_ID,
    POLSIA_API_BASE_URL: process.env.POLSIA_API_BASE_URL,
    POLSIA_API_KEY: process.env.POLSIA_API_KEY,
    GOOGLE_SIGNIN_CLIENT_SECRET: process.env.GOOGLE_SIGNIN_CLIENT_SECRET,
    NEXT_PUBLIC_POLSIA_GOOGLE_SIGNIN: process.env.NEXT_PUBLIC_POLSIA_GOOGLE_SIGNIN,
    NEXT_PUBLIC_GOOGLE_SIGNIN_CLIENT_ID: process.env.NEXT_PUBLIC_GOOGLE_SIGNIN_CLIENT_ID,
    // @polsia:contrib better-auth end
    // @polsia:contrib web-search start
    // @polsia:contrib web-search end
    // @polsia:contrib ai start
    POLSIA_AI_BASE_URL: process.env.POLSIA_AI_BASE_URL,
    POLSIA_API_TOKEN: process.env.POLSIA_API_TOKEN,
    // @polsia:contrib ai end
    // @polsia:contrib stripe-billing start
    // @polsia:contrib stripe-billing end
    // @polsia:contrib file-upload start
    POLSIA_R2_BASE_URL: process.env.POLSIA_R2_BASE_URL,
    // @polsia:contrib file-upload end
    BLOB_READ_WRITE_TOKEN: process.env.BLOB_READ_WRITE_TOKEN,
    STORAGE_DRIVER: process.env.STORAGE_DRIVER,
    GCS_BUCKET: process.env.GCS_BUCKET,
    GCP_PROJECT_NUMBER: process.env.GCP_PROJECT_NUMBER,
    GCP_WIF_POOL: process.env.GCP_WIF_POOL,
    GCP_WIF_PROVIDER: process.env.GCP_WIF_PROVIDER,
    GCP_SERVICE_ACCOUNT: process.env.GCP_SERVICE_ACCOUNT,
    FIRESTORE_PROJECT_ID: process.env.FIRESTORE_PROJECT_ID,
    FIRESTORE_DATABASE: process.env.FIRESTORE_DATABASE,
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
    TELEGRAM_CHANNEL_CHAT_ID: process.env.TELEGRAM_CHANNEL_CHAT_ID,
    NEXT_PUBLIC_TELEGRAM_BOT_USERNAME: process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME,
    APPLE_TEAM_ID: process.env.APPLE_TEAM_ID,
    // @polsia:slot env_runtime end
  },
  emptyStringAsUndefined: true,
  // SKIP_ENV_VALIDATION=1 bypasses validation for envless builds (lint/CI/local).
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
});
