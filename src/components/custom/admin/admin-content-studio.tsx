// @polsia:user-owned
'use client';

import {
  ArrowUpRight,
  Check,
  Clapperboard,
  Copy,
  Download,
  FileText,
  Layers3,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api-client';
import { contentStudioMarkdown } from '@/lib/business/content-studio';
import { CONTENT_STUDIO_DEMO } from '@/lib/business/content-studio-demo';
import {
  CONTENT_STUDIO_LIMITS,
  type ContentStudioPlan,
  type ContentStudioProvider,
  type ContentStudioResult,
  ContentStudioResultSchema,
  type ContentStudioStatus,
  ContentStudioStatusSchema,
} from '@/lib/contracts/content-studio';
import styles from './admin-content-studio.module.css';

type Material = { id: string; title: string; text: string };
type Panel = 'concept' | 'storyboard' | 'sources';

function problemMessage(error: unknown, fallback: string) {
  const cause = error instanceof Error ? error.cause : null;
  if (cause && typeof cause === 'object') {
    if ('message' in cause && typeof cause.message === 'string') return cause.message;
    if ('error' in cause) {
      if (cause.error === 'unauthorized') return 'La sessione è scaduta. Accedi di nuovo.';
      if (cause.error === 'admin_required')
        return 'Questo studio è riservato al tuo account amministratore.';
      if (cause.error === 'not_configured')
        return 'Il modello selezionato non è configurato sul server.';
    }
  }
  return fallback;
}

export function contentPlanMarkdown(plan: ContentStudioPlan, origin: string): string {
  return [
    `# ${plan.title}`,
    '',
    origin,
    '',
    plan.logline,
    '',
    `**Formato:** ${plan.aspectRatio} · ${plan.durationSeconds} secondi`,
    `**Hook:** ${plan.hook}`,
    `**Payoff:** ${plan.tagline}`,
    `**CTA:** ${plan.cta}`,
    '',
    '## Storyboard',
    ...plan.scenes.flatMap((scene, index) => [
      '',
      `### ${index + 1}. ${scene.start}–${scene.end} s`,
      '',
      `**Immagine:** ${scene.visual}`,
      `**Testo:** ${scene.onScreen || 'Nessuno'}`,
      `**Voce:** ${scene.voiceover || 'Nessuna'}`,
      `**Suono:** ${scene.sound}`,
      `**Prompt video:** ${scene.prompt}`,
    ]),
    '',
    '## Didascalia',
    '',
    plan.caption,
    '',
    '## Riferimenti alle fonti',
    ...plan.claims.flatMap((claim) => [
      '',
      `- ${claim.text}`,
      `  Fonte: ${claim.sourceId}`,
      `  Estratto: ${claim.quote}`,
    ]),
    '',
    '## Produzione',
    ...plan.productionNotes.map((note) => `- ${note}`),
    '',
    plan.originalityNote,
  ].join('\n');
}

function downloadText(name: string, value: string, mime: string) {
  const url = URL.createObjectURL(new Blob([value], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function AdminContentStudio() {
  const id = useId();
  const importer = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const nextMaterialId = useRef(0);
  const [status, setStatus] = useState<ContentStudioStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingProblem, setLoadingProblem] = useState<string | null>(null);
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [materialTitle, setMaterialTitle] = useState('');
  const [materialText, setMaterialText] = useState('');
  const [provider, setProvider] = useState<ContentStudioProvider>('claude');
  const [duration, setDuration] = useState<21 | 24 | 30>(24);
  const [objective, setObjective] = useState(
    'Far conoscere Solcomusic e invitare ad aprire il sito.',
  );
  const [direction, setDirection] = useState(
    'Il feed si avvolge: i contenuti diventano un vinile. Nero, argento, tipografia essenziale. Un solo meccanismo visivo memorabile.',
  );
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<ContentStudioResult | null>(null);
  const [panel, setPanel] = useState<Panel>('concept');

  const loadSources = useCallback(async () => {
    setLoading(true);
    setLoadingProblem(null);
    try {
      const data = await apiFetch('/api/admin/content-studio', {
        schema: ContentStudioStatusSchema,
      });
      if (!mounted.current) return;
      setStatus(data);
      setSelectedSources(data.sources.map((source) => source.id));
      const available = data.providers.find((candidate) => candidate.configured);
      if (available) setProvider(available.id);
    } catch (error) {
      if (mounted.current)
        setLoadingProblem(problemMessage(error, 'Non riesco a leggere le fonti. Riprova.'));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void loadSources();
    return () => {
      mounted.current = false;
    };
  }, [loadSources]);

  const limits = status?.limits ?? CONTENT_STUDIO_LIMITS;
  const selectedProvider = status?.providers.find((candidate) => candidate.id === provider);
  const totalMaterialChars = materials.reduce((sum, item) => sum + item.text.length, 0);
  const plan = result?.plan ?? CONTENT_STUDIO_DEMO;
  const resultOrigin = result
    ? `Bozza AI · ${result.provider} · ${result.model}`
    : 'Esempio editoriale · preparato per Solco';
  const sourcesForResult = result?.sources ?? status?.sources ?? [];

  function addMaterial() {
    const title = materialTitle.trim();
    const text = materialText.trim();
    if (!title || !text) {
      setProblem('Dai un titolo al materiale e inserisci il testo da usare.');
      return;
    }
    if (
      materials.length >= limits.maxMaterials ||
      totalMaterialChars + text.length > limits.maxTotalMaterialChars
    ) {
      setProblem('Hai raggiunto il limite dei materiali. Rimuovi un testo o accorcialo.');
      return;
    }
    const materialId = `${id}-material-${nextMaterialId.current++}`;
    setMaterials((current) => [...current, { id: materialId, title, text }]);
    setMaterialTitle('');
    setMaterialText('');
    setProblem(null);
  }

  async function importText(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/\.(txt|md|csv|json)$/i.test(file.name)) {
      setProblem(
        'Importa un file TXT, Markdown, CSV o JSON. Per audio e video incolla la trascrizione.',
      );
      return;
    }
    if (file.size > limits.maxMaterialChars * 4) {
      setProblem('Il file è troppo grande. Importa un estratto del contenuto.');
      return;
    }
    try {
      const text = await file.text();
      if (text.length > limits.maxMaterialChars || text.includes('\0')) {
        setProblem(
          'Il testo supera il limite o contiene dati binari. Scegli un estratto leggibile.',
        );
        return;
      }
      setMaterialTitle(file.name.slice(0, 120));
      setMaterialText(text);
      setProblem(null);
    } catch {
      setProblem('Non riesco a leggere questo file. Puoi incollare il testo nel campo.');
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !selectedProvider?.configured) return;
    if (materialTitle.trim() || materialText.trim()) {
      setProblem('Aggiungi il materiale alla selezione prima di generare, oppure svuota i campi.');
      return;
    }
    setPending(true);
    setProblem(null);
    try {
      const next = await apiFetch('/api/admin/content-studio', {
        method: 'POST',
        body: JSON.stringify({
          provider,
          durationSeconds: duration,
          sourceIds: selectedSources,
          materials: materials.map(({ title, text }) => ({ title, text })),
          objective,
          creativeDirection: direction,
        }),
        schema: ContentStudioResultSchema,
      });
      if (mounted.current) {
        setResult(next);
        setPanel('concept');
        toast.success('La bozza è pronta da rivedere.');
      }
    } catch (error) {
      if (mounted.current)
        setProblem(problemMessage(error, 'La generazione non è riuscita. Riprova tra poco.'));
    } finally {
      if (mounted.current) setPending(false);
    }
  }

  async function copyPlan() {
    try {
      await navigator.clipboard.writeText(
        result ? contentStudioMarkdown(result) : contentPlanMarkdown(plan, resultOrigin),
      );
      toast.success('Copione copiato.');
    } catch {
      toast.error('Copia non disponibile. Usa il download del kit.');
    }
  }

  return (
    <div className={styles.studio}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>SOLCO / CONTENT STUDIO</p>
          <h1>
            La tua musica.
            <br />
            <span>La prossima storia.</span>
          </h1>
          <p className={styles.intro}>
            Parti dal tuo sito e dai tuoi materiali. Trasformali in un concept, un copione e uno
            storyboard pronti per la produzione.
          </p>
        </div>
        <div className={styles.headerMark} aria-hidden="true">
          <div />
          <span>S</span>
        </div>
      </header>

      <section className={styles.workflow} aria-label="Come funziona">
        <span>
          <b>01</b> Scegli le fonti
        </span>
        <span>
          <b>02</b> Dai una direzione
        </span>
        <span>
          <b>03</b> Genera il progetto
        </span>
      </section>

      <div className={styles.workspace}>
        <form className={styles.editor} onSubmit={submit} aria-busy={pending}>
          <fieldset className={styles.editorFields} disabled={pending}>
            <section className={styles.section}>
              <div className={styles.sectionHeading}>
                <Layers3 aria-hidden="true" size={18} />
                <h2>Il materiale di partenza</h2>
              </div>
              <p className={styles.help}>
                I testi che alimentano il sito, aggiornati dalla versione installata.
              </p>
              {loading ? <output className={styles.help}>Lettura delle fonti…</output> : null}
              {loadingProblem ? (
                <div className={styles.error} role="alert">
                  <p>{loadingProblem}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadSources()}
                  >
                    <RefreshCw size={14} /> Riprova
                  </Button>
                </div>
              ) : null}
              <div className={styles.sources}>
                {status?.sources.map((source) => (
                  <details key={source.id} className={styles.source}>
                    <summary>
                      <label className={styles.sourceLabel}>
                        <input
                          type="checkbox"
                          checked={selectedSources.includes(source.id)}
                          onChange={(event) =>
                            setSelectedSources((current) =>
                              event.target.checked
                                ? [...current, source.id]
                                : current.filter((value) => value !== source.id),
                            )
                          }
                        />
                        <span>{source.title}</span>
                      </label>
                      <span className={styles.sourceTag}>SITO</span>
                    </summary>
                    <p>{source.text}</p>
                  </details>
                ))}
              </div>
              <details className={styles.materialEditor}>
                <summary>
                  <Plus size={16} aria-hidden="true" /> Aggiungi un tuo materiale{' '}
                  <span>
                    {materials.length}/{limits.maxMaterials}
                  </span>
                </summary>
                <div className={styles.materialFields}>
                  <Label htmlFor={`${id}-material-title`}>Titolo del materiale</Label>
                  <Input
                    id={`${id}-material-title`}
                    value={materialTitle}
                    maxLength={120}
                    placeholder="Es. Presentazione del mio nuovo brano"
                    onChange={(event) => setMaterialTitle(event.target.value)}
                  />
                  <Label htmlFor={`${id}-material-text`}>Testo, descrizione o trascrizione</Label>
                  <Textarea
                    id={`${id}-material-text`}
                    value={materialText}
                    maxLength={limits.maxMaterialChars}
                    rows={5}
                    placeholder="Incolla il contenuto che vuoi trasformare…"
                    onChange={(event) => setMaterialText(event.target.value)}
                  />
                  <p className={styles.help}>
                    TXT, Markdown, CSV o JSON. Audio e video: aggiungi la trascrizione o una
                    descrizione.
                  </p>
                  <input
                    ref={importer}
                    className={styles.hidden}
                    type="file"
                    accept=".txt,.md,.csv,.json,text/plain,text/markdown,application/json,text/csv"
                    aria-label="Importa un testo"
                    onChange={(event) => void importText(event)}
                  />
                  <div className={styles.actions}>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => importer.current?.click()}
                    >
                      <FileText size={14} /> Importa testo
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={addMaterial}
                      disabled={materials.length >= limits.maxMaterials}
                    >
                      <Plus size={14} /> Aggiungi
                    </Button>
                  </div>
                </div>
              </details>
              {materials.map((material) => (
                <div className={styles.materialChip} key={material.id}>
                  <FileText size={14} aria-hidden="true" />
                  <span>{material.title}</span>
                  <button
                    type="button"
                    aria-label={`Rimuovi ${material.title}`}
                    onClick={() =>
                      setMaterials((current) => current.filter((item) => item.id !== material.id))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHeading}>
                <Clapperboard aria-hidden="true" size={18} />
                <h2>La direzione creativa</h2>
              </div>
              <Label htmlFor={`${id}-objective`}>Che cosa vuoi ottenere?</Label>
              <Textarea
                id={`${id}-objective`}
                value={objective}
                minLength={3}
                maxLength={500}
                required
                rows={2}
                onChange={(event) => setObjective(event.target.value)}
              />
              <Label htmlFor={`${id}-direction`}>L’idea da sviluppare</Label>
              <Textarea
                id={`${id}-direction`}
                value={direction}
                maxLength={1200}
                rows={4}
                onChange={(event) => setDirection(event.target.value)}
              />
              <div className={styles.controls}>
                <div>
                  <Label htmlFor={`${id}-duration`}>Durata</Label>
                  <select
                    id={`${id}-duration`}
                    value={duration}
                    onChange={(event) => setDuration(Number(event.target.value) as 21 | 24 | 30)}
                  >
                    <option value={21}>21 secondi</option>
                    <option value={24}>24 secondi</option>
                    <option value={30}>30 secondi</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor={`${id}-provider`}>Autore AI</Label>
                  <select
                    id={`${id}-provider`}
                    value={provider}
                    onChange={(event) => setProvider(event.target.value as ContentStudioProvider)}
                  >
                    <option value="claude">
                      Claude
                      {status && !status.providers.find((item) => item.id === 'claude')?.configured
                        ? ' · da configurare'
                        : ''}
                    </option>
                    <option value="gemini">
                      Gemini
                      {status && !status.providers.find((item) => item.id === 'gemini')?.configured
                        ? ' · da configurare'
                        : ''}
                    </option>
                  </select>
                </div>
              </div>
              {!loading && status && !selectedProvider?.configured ? (
                <p className={styles.configNotice}>
                  Configura {provider === 'claude' ? 'Claude' : 'Gemini'} sul server per generare
                  nuove bozze. Puoi già esplorare ed esportare il concept di esempio.
                </p>
              ) : null}
              <p className={styles.help}>
                Le fonti selezionate saranno inviate al modello scelto quando premi Genera. Il kit
                resta in questa sessione finché non lo esporti.
              </p>
              {problem ? (
                <p className={styles.error} role="alert">
                  {problem}
                </p>
              ) : null}
              <Button
                className={styles.generate}
                type="submit"
                disabled={
                  pending ||
                  loading ||
                  !selectedProvider?.configured ||
                  (selectedSources.length === 0 && materials.length === 0)
                }
              >
                {pending ? (
                  <Loader2 className={styles.spinner} size={17} aria-hidden="true" />
                ) : (
                  <Sparkles size={17} aria-hidden="true" />
                )}
                {pending ? 'Sto scrivendo il tuo spot…' : 'Genera concept e storyboard'}
                {!pending ? <ArrowUpRight size={17} aria-hidden="true" /> : null}
              </Button>
              <p className={styles.smallPrint}>
                Genera il progetto dello spot: copione e prompt, pronti da rivedere e produrre.
              </p>
            </section>
          </fieldset>
        </form>

        <section className={styles.output} aria-label="Progetto dello spot" aria-live="polite">
          <div className={styles.outputTop}>
            <span className={styles.statusBadge}>
              <span />
              {result ? 'BOZZA AI' : 'CONCEPT DI ESEMPIO'}
            </span>
            <span>
              {plan.durationSeconds}s / {plan.aspectRatio}
            </span>
          </div>
          <div className={styles.cover}>
            <div className={styles.coverRecord} aria-hidden="true">
              <span>solco</span>
            </div>
            <div className={styles.coverText}>
              <p>UN’IDEA. UN SOLO GESTO.</p>
              <h2>{plan.title}</h2>
              <span>{plan.hook}</span>
            </div>
          </div>
          <div className={styles.tabs} role="tablist" aria-label="Sezioni del kit">
            {(
              [
                ['concept', 'Concept'],
                ['storyboard', 'Storyboard'],
                ['sources', 'Fonti'],
              ] as const
            ).map(([key, title]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`${id}-tab-${key}`}
                aria-controls={`${id}-panel`}
                aria-selected={panel === key}
                tabIndex={panel === key ? 0 : -1}
                onClick={() => setPanel(key)}
                onKeyDown={(event) => {
                  const keys: Panel[] = ['concept', 'storyboard', 'sources'];
                  const current = keys.indexOf(key);
                  const nextIndex =
                    event.key === 'ArrowRight'
                      ? (current + 1) % keys.length
                      : event.key === 'ArrowLeft'
                        ? (current + keys.length - 1) % keys.length
                        : event.key === 'Home'
                          ? 0
                          : event.key === 'End'
                            ? keys.length - 1
                            : -1;
                  const next = keys[nextIndex];
                  if (next) {
                    event.preventDefault();
                    setPanel(next);
                    event.currentTarget.parentElement
                      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                      [nextIndex]?.focus();
                  }
                }}
              >
                {title}
              </button>
            ))}
          </div>
          <div
            className={styles.panel}
            id={`${id}-panel`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-${panel}`}
          >
            {panel === 'concept' ? (
              <div className={styles.concept}>
                <p className={styles.logline}>{plan.logline}</p>
                <div className={styles.copyBlock}>
                  <span>IL PAYOFF</span>
                  <p>{plan.tagline}</p>
                </div>
                <div className={styles.copyBlock}>
                  <span>L’INVITO</span>
                  <p>{plan.cta}</p>
                </div>
                <div className={styles.copyBlock}>
                  <span>LA DIDASCALIA</span>
                  <p>{plan.caption}</p>
                </div>
                <details className={styles.notes}>
                  <summary>Note di produzione</summary>
                  <ul>
                    {plan.productionNotes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                  <p>{plan.originalityNote}</p>
                </details>
              </div>
            ) : null}
            {panel === 'storyboard' ? (
              <ol className={styles.storyboard}>
                {plan.scenes.map((scene, index) => (
                  <li key={scene.start}>
                    <div className={styles.sceneMeta}>
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      <b>
                        {scene.start}–{scene.end} s
                      </b>
                    </div>
                    <p className={styles.sceneVisual}>{scene.visual}</p>
                    {scene.onScreen ? <blockquote>{scene.onScreen}</blockquote> : null}
                    {scene.voiceover ? (
                      <p>
                        <b>Voce</b> {scene.voiceover}
                      </p>
                    ) : null}
                    <p>
                      <b>Suono</b> {scene.sound}
                    </p>
                    <details className={styles.notes}>
                      <summary>Prompt video</summary>
                      <p>{scene.prompt}</p>
                    </details>
                  </li>
                ))}
              </ol>
            ) : null}
            {panel === 'sources' ? (
              <div className={styles.evidence}>
                <p className={styles.help}>
                  Ogni estratto è collegato a una fonte. Rivedi il significato delle affermazioni
                  prima di pubblicarle.
                </p>
                {plan.claims.map((claim) => {
                  const source = sourcesForResult.find((item) => item.id === claim.sourceId);
                  return (
                    <article key={`${claim.sourceId}-${claim.text}`}>
                      <div>
                        <Check size={16} aria-hidden="true" />
                        <h3>{claim.text}</h3>
                      </div>
                      <blockquote>{claim.quote}</blockquote>
                      <p>{source?.title ?? claim.sourceId}</p>
                      {source ? <small>{source.location}</small> : null}
                    </article>
                  );
                })}
              </div>
            ) : null}
          </div>
          <footer className={styles.outputFooter}>
            <p>{resultOrigin}</p>
            <div className={styles.actions}>
              <Button type="button" size="sm" variant="outline" onClick={() => void copyPlan()}>
                <Copy size={14} /> Copia
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadText(
                    'solco-content-kit.md',
                    result
                      ? contentStudioMarkdown(result)
                      : contentPlanMarkdown(plan, resultOrigin),
                    'text/markdown;charset=utf-8',
                  )
                }
              >
                <Download size={14} /> Kit
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  downloadText(
                    'solco-content-kit.json',
                    JSON.stringify(
                      {
                        origin: result ? 'ai' : 'editorial-example',
                        provider: result?.provider ?? null,
                        model: result?.model ?? null,
                        plan,
                        sources: sourcesForResult,
                      },
                      null,
                      2,
                    ),
                    'application/json;charset=utf-8',
                  )
                }
              >
                JSON
              </Button>
            </div>
          </footer>
        </section>
      </div>
    </div>
  );
}
