// @polsia:user-owned — bozza creativa da fonti del sito/materiali propri, solo admin verificato.
import 'server-only';
import { NextResponse } from 'next/server';
import {
  contentStudioStatus,
  generateContentStudio,
  resolveContentStudioSources,
} from '@/lib/business/content-studio.server';
import { enforceRateLimit, getRateLimitIdentity } from '@/lib/business/rate-limit.server';
import { readJsonLimited } from '@/lib/business/request-body.server';
import {
  CONTENT_STUDIO_REQUEST_BYTES,
  ContentStudioRequestSchema,
  ContentStudioResultSchema,
  ContentStudioStatusSchema,
} from '@/lib/contracts/content-studio';
import {
  musicRightsPrivateHeaders as privateHeaders,
  requireVerifiedMusicRightsAdmin,
} from '@/lib/music/rights-admin.server';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;

function failure(error: string, message: string, status: number, errors?: Record<string, string>) {
  return NextResponse.json(
    { error, message, ...(errors ? { errors } : {}) },
    { status, headers: privateHeaders },
  );
}

export async function GET(request: Request) {
  const access = await requireVerifiedMusicRightsAdmin(request);
  if (!access.allowed) return access.response;
  return NextResponse.json(ContentStudioStatusSchema.parse(contentStudioStatus()), {
    headers: privateHeaders,
  });
}

const failureStatus = {
  not_configured: 503,
  invalid_model: 503,
  refused: 422,
  busy: 503,
  failed: 502,
  invalid_output: 502,
} as const;
const failureMessage = {
  not_configured:
    'Il provider scelto non è configurato o non accetta le credenziali. Controlla la configurazione sul server.',
  invalid_model:
    'Il modello configurato non appartiene al provider scelto. Controlla la configurazione sul server.',
  refused:
    'Il provider non ha prodotto questa bozza. Modifica il brief prima di un nuovo tentativo.',
  busy: 'Il provider non è disponibile in questo momento. Nessun altro provider è stato chiamato.',
  failed: 'Il provider non ha completato la generazione. La bozza non è disponibile.',
  invalid_output:
    'La risposta non supera i controlli su struttura, tempi o citazioni. Nessuna bozza è stata accettata.',
} as const;

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return failure('forbidden_origin', 'Origine della richiesta non consentita.', 403);
  const access = await requireVerifiedMusicRightsAdmin(request);
  if (!access.allowed) return access.response;
  if (
    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  ) {
    return failure('invalid_content_type', 'Invia una richiesta JSON.', 415);
  }
  const body = await readJsonLimited(request, CONTENT_STUDIO_REQUEST_BYTES);
  if (!body.ok)
    return failure(
      body.error,
      body.status === 413
        ? 'La richiesta supera il limite consentito.'
        : 'Il corpo non contiene JSON valido.',
      body.status,
    );
  const parsed = ContentStudioRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? 'objective');
      errors[field] ??= issue.message;
    }
    return failure('invalid_request', 'Controlla i campi del brief.', 400, errors);
  }
  const selected = resolveContentStudioSources(parsed.data);
  if (!selected.ok)
    return failure(
      selected.error,
      'Una fonte selezionata non è disponibile. Aggiorna il pannello.',
      400,
      { sourceIds: 'Seleziona solo fonti presenti nel pannello.' },
    );

  const limited =
    (await enforceRateLimit(
      'admin.content-studio',
      getRateLimitIdentity(access.user.id, request.headers),
    )) ?? (await enforceRateLimit('admin.content-studio.global', 'global'));
  if (limited) {
    for (const [name, value] of Object.entries(privateHeaders)) limited.headers.set(name, value);
    return limited;
  }
  const outcome = await generateContentStudio(parsed.data, selected.sources);
  if (!outcome.ok)
    return failure(outcome.error, failureMessage[outcome.error], failureStatus[outcome.error]);
  const result = ContentStudioResultSchema.safeParse(outcome.result);
  if (!result.success) return failure('invalid_output', failureMessage.invalid_output, 502);
  return NextResponse.json(result.data, { headers: privateHeaders });
}
