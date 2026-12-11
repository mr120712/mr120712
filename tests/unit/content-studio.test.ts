// @polsia:user-owned
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  contentStudioMarkdown,
  contentStudioModelAllowed,
  parseContentStudioJson,
  validateContentStudioPlan,
} from '@/lib/business/content-studio';
import {
  CONTENT_STUDIO_LIMITS,
  type ContentStudioPlan,
  type ContentStudioProvider,
  ContentStudioRequestSchema,
  type ContentStudioSource,
} from '@/lib/contracts/content-studio';

const source: ContentStudioSource = {
  id: 'site-player',
  title: 'Player',
  location: 'Testo pubblico del sito',
  text: 'Musica · Radio dal vivo · Podcast\nTre modi di ascoltare. Un solo player.',
  kind: 'site',
};
const request = {
  provider: 'claude',
  durationSeconds: 24,
  sourceIds: ['site-player'],
  materials: [],
  objective: 'Far conoscere Solco',
  creativeDirection: 'Un vinile che diventa interfaccia',
};

function plan(): ContentStudioPlan {
  return {
    title: 'Il solco prende vita',
    logline: 'Un vinile rivela i modi di ascoltare.',
    hook: 'Dove ti porta il prossimo ascolto?',
    tagline: 'Ogni ascolto lascia un solco.',
    cta: 'Scopri Solco',
    caption: 'Musica, radio dal vivo e podcast. Scopri Solco.',
    aspectRatio: '9:16',
    durationSeconds: 24,
    scenes: [
      [0, 7],
      [7, 14],
      [14, 24],
    ].map(([start, end]) => ({
      start: start as number,
      end: end as number,
      visual: 'Un vinile nero con luce radente.',
      voiceover: '',
      onScreen: '',
      sound: 'Un impulso originale.',
      prompt: 'Macro di un vinile, luce radente.',
    })),
    claims: [
      {
        text: 'Musica, radio dal vivo e podcast',
        sourceId: source.id,
        quote: 'Musica · Radio dal vivo · Podcast',
      },
    ],
    productionNotes: ['Piano da rivedere, video da produrre.'],
    originalityNote: 'Metafora del vinile sviluppata per questo brief.',
  };
}

describe('Studio contenuti: contratto di ingresso', () => {
  it.each([21, 24, 30])('accetta la durata esplicita %s', (durationSeconds) => {
    expect(ContentStudioRequestSchema.safeParse({ ...request, durationSeconds }).success).toBe(
      true,
    );
  });

  it('rifiuta provider aggiuntivi, URL e ID ripetuti', () => {
    expect(ContentStudioRequestSchema.safeParse({ ...request, provider: 'openai' }).success).toBe(
      false,
    );
    expect(
      ContentStudioRequestSchema.safeParse({ ...request, url: 'https://example.test' }).success,
    ).toBe(false);
    expect(
      ContentStudioRequestSchema.safeParse({
        ...request,
        sourceIds: ['site-player', 'site-player'],
      }).success,
    ).toBe(false);
  });

  it('richiede una fonte e limita singolo materiale, numero e totale', () => {
    expect(ContentStudioRequestSchema.safeParse({ ...request, sourceIds: [] }).success).toBe(false);
    const material = {
      title: 'Materiale proprio',
      text: 'a'.repeat(CONTENT_STUDIO_LIMITS.maxMaterialChars),
    };
    expect(
      ContentStudioRequestSchema.safeParse({ ...request, sourceIds: [], materials: [material] })
        .success,
    ).toBe(true);
    expect(
      ContentStudioRequestSchema.safeParse({
        ...request,
        materials: [{ ...material, text: `${material.text}a` }],
      }).success,
    ).toBe(false);
    expect(
      ContentStudioRequestSchema.safeParse({
        ...request,
        materials: [material, material, material],
      }).success,
    ).toBe(false);
    expect(
      ContentStudioRequestSchema.safeParse({
        ...request,
        materials: Array.from({ length: 4 }, () => ({ title: 'x', text: 'x' })),
      }).success,
    ).toBe(false);
  });
});

describe('Studio contenuti: piano e riscontri delle fonti', () => {
  it('accetta tempi continui e una citazione realmente presente', () => {
    expect(validateContentStudioPlan(plan(), [source], 24)).toEqual({ ok: true, plan: plan() });
  });

  it('rifiuta quote inventate, fonti non selezionate e fonti con ID duplicato', () => {
    const output = plan();
    const claim = output.claims[0];
    if (!claim) throw new Error('test setup');
    claim.quote = 'Tutta la musica è gratis';
    expect(validateContentStudioPlan(output, [source], 24).ok).toBe(false);
    claim.quote = source.text;
    claim.sourceId = 'site-unselected';
    expect(validateContentStudioPlan(output, [source], 24).ok).toBe(false);
    expect(validateContentStudioPlan(plan(), [source, source], 24).ok).toBe(false);
  });

  it.each(['gap', 'overlap', 'start', 'end', 'zero'] as const)(
    'rifiuta timeline non valide: %s',
    (kind) => {
      const output = plan();
      const [first, second, third] = output.scenes;
      if (!first || !second || !third) throw new Error('test setup');
      if (kind === 'gap') second.start += 0.1;
      if (kind === 'overlap') second.start -= 0.1;
      if (kind === 'start') first.start = 1;
      if (kind === 'end') third.end = 23;
      if (kind === 'zero') second.end = second.start;
      expect(validateContentStudioPlan(output, [source], 24).ok).toBe(false);
    },
  );

  it('non accetta una durata diversa dal brief o un piano senza claim', () => {
    expect(validateContentStudioPlan(plan(), [source], 21).ok).toBe(false);
    expect(validateContentStudioPlan({ ...plan(), claims: [] }, [source], 24).ok).toBe(false);
  });

  it('limita il JSON, rifiuta output parziale e non esegue testo o HTML', () => {
    const text = JSON.stringify(plan());
    expect(parseContentStudioJson(`\`\`\`json\n${text}\n\`\`\``)).toEqual(plan());
    expect(parseContentStudioJson(`Risposta: ${text}`)).toBeNull();
    expect(parseContentStudioJson('<script>alert(1)</script>')).toBeNull();
    expect(parseContentStudioJson(' '.repeat(48_001))).toBeNull();
  });

  it('accetta soltanto la famiglia del provider esplicito', () => {
    expect(contentStudioModelAllowed('claude', 'claude-sonnet-5-5')).toBe(true);
    expect(contentStudioModelAllowed('gemini', 'gemini-2.5-flash')).toBe(true);
    expect(contentStudioModelAllowed('gemini', 'gemma-3-27b-it')).toBe(false);
    expect(contentStudioModelAllowed('gemini', 'claude-sonnet-5-5')).toBe(false);
    expect(contentStudioModelAllowed('claude', 'gpt-6')).toBe(false);
    expect(contentStudioModelAllowed('other' as ContentStudioProvider, 'gemini-2.5-flash')).toBe(
      false,
    );
    expect(contentStudioModelAllowed('gemini', 'gemini-test/../../v1')).toBe(false);
  });

  it('esporta il piano con fonti, senza presentarlo come un video già pronto', () => {
    const markdown = contentStudioMarkdown({
      plan: plan(),
      provider: 'claude',
      model: 'claude-sonnet-5-5',
      sources: [source],
    });
    expect(markdown).toContain('non un video renderizzato');
    expect(markdown).toContain(source.text);
    expect(markdown).toContain('non sono una verifica indipendente');
    expect(markdown).toContain('14–24 s');
  });
});
