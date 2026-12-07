// @polsia:user-owned — controlli puri e esportazione del piano; nessuna chiamata a provider.
import {
  type ContentStudioPlan,
  ContentStudioPlanSchema,
  type ContentStudioProvider,
  type ContentStudioResult,
  type ContentStudioSource,
} from '@/lib/contracts/content-studio';

export const CONTENT_STUDIO_OUTPUT_CHARS = 48_000;

/** Il nome del modello non può cambiare famiglia o diventare un URL scelto dal chiamante. */
export function contentStudioModelAllowed(provider: ContentStudioProvider, model: string) {
  if (model.length > 120) return false;
  return provider === 'claude'
    ? /^claude-(?:haiku|sonnet|opus)-[a-z0-9][a-z0-9.-]*$/.test(model)
    : provider === 'gemini' && /^gemini-[a-z0-9][a-z0-9.-]*$/.test(model);
}

/** Accetta JSON intero o un solo blocco JSON, mai pezzi arbitrari di una risposta. */
export function parseContentStudioJson(text: string): unknown {
  if (text.length > CONTENT_STUDIO_OUTPUT_CHARS) return null;
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*)\n```$/i.exec(trimmed);
  try {
    return JSON.parse(fenced?.[1] ?? trimmed);
  } catch {
    return null;
  }
}

/**
 * Controlla forma, tempi e citazioni letterali. La corrispondenza di una citazione NON prova
 * automaticamente la verità o l'implicazione semantica del claim: l'admin rivede sempre la bozza.
 */
export function validateContentStudioPlan(
  raw: unknown,
  sources: readonly ContentStudioSource[],
  durationSeconds: number,
): { ok: true; plan: ContentStudioPlan } | { ok: false; error: 'invalid_output' } {
  const parsed = ContentStudioPlanSchema.safeParse(raw);
  if (!parsed.success || parsed.data.durationSeconds !== durationSeconds) {
    return { ok: false, error: 'invalid_output' };
  }
  const byId = new Map(sources.map((source) => [source.id, source]));
  if (byId.size !== sources.length) return { ok: false, error: 'invalid_output' };
  for (const claim of parsed.data.claims) {
    const source = byId.get(claim.sourceId);
    if (!source || !source.text.includes(claim.quote)) {
      return { ok: false, error: 'invalid_output' };
    }
  }
  return { ok: true, plan: parsed.data };
}

/** Testo esportabile: include fonti e attribuzioni, senza metadati o segreti del provider. */
export function contentStudioMarkdown(result: ContentStudioResult): string {
  const { plan } = result;
  return [
    `# ${plan.title}`,
    '',
    'Bozza creativa da rivedere. Questo file contiene un piano di produzione, non un video renderizzato.',
    '',
    `Formato: ${plan.aspectRatio} · Durata: ${plan.durationSeconds} s · Provider: ${result.provider} · Modello: ${result.model}`,
    '',
    plan.logline,
    '',
    `**Gancio:** ${plan.hook}`,
    '',
    `**Firma:** ${plan.tagline}`,
    '',
    `**Invito all'azione:** ${plan.cta}`,
    '',
    '## Scene',
    ...plan.scenes.flatMap((scene, index) => [
      '',
      `### ${index + 1}. ${scene.start}–${scene.end} s`,
      '',
      `**Immagine:** ${scene.visual}`,
      '',
      `**Voce:** ${scene.voiceover || 'Nessuna'}`,
      '',
      `**Testo a schermo:** ${scene.onScreen || 'Nessuno'}`,
      '',
      `**Suono:** ${scene.sound || 'Nessuno'}`,
      '',
      `**Prompt di produzione:** ${scene.prompt}`,
    ]),
    '',
    '## Didascalia',
    '',
    plan.caption,
    '',
    '## Affermazioni e citazioni delle fonti',
    '',
    'Le citazioni corrispondono al testo delle fonti; non sono una verifica indipendente dei fatti.',
    ...plan.claims.flatMap((claim) => [
      '',
      `- ${claim.text} (${claim.sourceId})`,
      `  Citazione: ${claim.quote}`,
    ]),
    '',
    '## Note di produzione',
    '',
    ...plan.productionNotes.map((note) => `- ${note}`),
    '',
    `**Originalità:** ${plan.originalityNote}`,
    '',
    '## Fonti incluse',
    ...result.sources.flatMap((source) => [
      '',
      `### ${source.title} (${source.id})`,
      '',
      `Provenienza: ${source.location}`,
      '',
      source.text,
    ]),
    '',
  ].join('\n');
}
