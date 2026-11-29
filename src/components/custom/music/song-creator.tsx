// @polsia:user-owned — «Crea musica con l'AI» (/dashboard/crea-musica): canzoni con voce,
// strumentali, beat, jingle, colonne sonore, loop ed effetti sonori in tutti i generi, con la quota
// mensile del piano e la libreria personale (file privati, ascoltabili solo dall'autore).
'use client';

import {
  AudioLines,
  CircleAlert,
  Download,
  LockKeyhole,
  Music2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api-client';
import {
  AI_MUSIC_GENRES,
  AI_MUSIC_KIND_INFO,
  AI_MUSIC_KINDS,
  AI_MUSIC_LYRICS_MAX,
  AI_MUSIC_PROMPT_MAX,
  type AiMusicCreation,
  type AiMusicKind,
  type AiMusicLibrary,
  AiMusicLibrarySchema,
  CreateSongResponseSchema,
  createSongRequestSchema,
} from '@/lib/contracts/music-generation';

type ErrorBody = { error?: unknown; message?: unknown; errors?: Record<string, unknown> };

function errorBody(error: unknown): ErrorBody {
  if (!(error instanceof Error) || !error.cause || typeof error.cause !== 'object') return {};
  return error.cause as ErrorBody;
}

function accessMessage(code: unknown) {
  switch (code) {
    case 'Unauthorized':
      return 'Accedi per creare musica con l’AI.';
    case 'pro_required':
    case 'pro_identity_unavailable':
    case 'pro_identity_mismatch':
      return 'Crea musica con l’AI è incluso nei piani Premium, Premium Plus e Family.';
    case 'pro_status_unavailable':
    case 'pro_entitlement_unavailable':
      return 'Non è stato possibile verificare il tuo piano. Riprova più tardi.';
    case 'music_provider_not_configured':
      return 'La creazione musicale non è ancora attiva. Riprova più tardi.';
    default:
      return 'Non è stato possibile caricare la libreria. Riprova più tardi.';
  }
}

function formatSeconds(total: number) {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')} min` : `${s} s`;
}

export function SongCreator() {
  const [library, setLibrary] = useState<AiMusicLibrary | null>(null);
  const [blocked, setBlocked] = useState<{ code: unknown } | null>(null);
  const [kind, setKind] = useState<AiMusicKind>('song');
  const [genre, setGenre] = useState<string>('');
  const [prompt, setPrompt] = useState('');
  const [lyrics, setLyrics] = useState('');
  const [duration, setDuration] = useState(AI_MUSIC_KIND_INFO.song.defaultSeconds);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const info = AI_MUSIC_KIND_INFO[kind];

  const load = useCallback(() => {
    apiFetch('/api/music-generation', { schema: AiMusicLibrarySchema })
      .then((value) => {
        setLibrary(value);
        setBlocked(null);
      })
      .catch((error: unknown) => setBlocked({ code: errorBody(error).error }));
  }, []);

  useEffect(load, []);

  function chooseKind(next: AiMusicKind) {
    setKind(next);
    setDuration(AI_MUSIC_KIND_INFO[next].defaultSeconds);
    if (!AI_MUSIC_KIND_INFO[next].genres) setGenre('');
    setErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors({});
    const parsed = createSongRequestSchema.safeParse({
      kind,
      genre: genre || null,
      prompt,
      lyrics: info.lyrics && lyrics.trim() ? lyrics : undefined,
      durationSeconds: duration,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiFetch('/api/music-generation', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed.data),
        schema: CreateSongResponseSchema,
      });
      setLibrary((current) =>
        current
          ? { ...current, quota: created.quota, items: [created.item, ...current.items] }
          : current,
      );
      setPrompt('');
      setLyrics('');
      toast.success('Il tuo brano è pronto.');
    } catch (error) {
      const body = errorBody(error);
      if (body.errors) {
        const next: Record<string, string> = {};
        for (const [field, message] of Object.entries(body.errors)) {
          if (typeof message === 'string') next[field] = message;
        }
        setErrors(next);
      } else {
        toast.error(
          typeof body.message === 'string' ? body.message : 'La creazione non è riuscita. Riprova.',
        );
      }
      if (body.error === 'monthly_quota_reached') load();
    } finally {
      setSubmitting(false);
    }
  }

  async function remove(item: AiMusicCreation) {
    if (!window.confirm(`Eliminare «${item.title}»? Il file verrà cancellato.`)) return;
    try {
      await fetch(`/api/music-generation/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      }).then((res) => {
        if (!res.ok && res.status !== 404) throw new Error(String(res.status));
      });
      setLibrary((current) =>
        current ? { ...current, items: current.items.filter((i) => i.id !== item.id) } : current,
      );
      toast.success('Brano eliminato.');
    } catch {
      toast.error('Non è stato possibile eliminare il brano.');
    }
  }

  const quota = library?.quota;
  const remaining = quota ? Math.max(0, quota.limit - quota.used) : 0;
  const canCreate = Boolean(library) && remaining > 0 && !submitting;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="space-y-3">
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-primary">
          Premium · Crea con l’AI
        </p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Crea musica con l’AI
        </h1>
        <p className="max-w-2xl text-base leading-7 text-muted-foreground">
          Canzoni con voce, strumentali, basi, jingle, colonne sonore, loop ed effetti sonori, in
          tutti i generi. Descrivi quello che immagini: i brani creati sono tuoi e restano privati
          nella tua libreria.
        </p>
      </header>

      {blocked ? (
        <section className="flex items-start gap-3 rounded-2xl border border-border bg-secondary/60 p-5 sm:p-6">
          <LockKeyhole aria-hidden="true" className="mt-1 size-5 shrink-0 text-primary" />
          <div className="space-y-3">
            <p className="text-sm leading-6 text-foreground">{accessMessage(blocked.code)}</p>
            {blocked.code === 'Unauthorized' ? (
              <Button asChild>
                <Link href="/login?callbackURL=%2Fdashboard%2Fcrea-musica">Accedi</Link>
              </Button>
            ) : blocked.code === 'pro_required' ? (
              <Button asChild>
                <Link href="/piani">Scopri i piani</Link>
              </Button>
            ) : null}
          </div>
        </section>
      ) : (
        <section className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(260px,0.7fr)]">
          <form
            onSubmit={handleSubmit}
            className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7"
          >
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-card-foreground">
                Cosa vuoi creare?
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {AI_MUSIC_KINDS.map((value) => {
                  const item = AI_MUSIC_KIND_INFO[value];
                  const selected = value === kind;
                  return (
                    <label
                      key={value}
                      className={`cursor-pointer rounded-xl border p-3 text-left transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
                        selected
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-background hover:bg-secondary/60'
                      }`}
                    >
                      <input
                        type="radio"
                        name="kind"
                        value={value}
                        checked={selected}
                        onChange={() => chooseKind(value)}
                        className="sr-only"
                      />
                      <span className="block text-sm font-semibold text-card-foreground">
                        {item.label}
                      </span>
                      <span className="block text-xs leading-5 text-muted-foreground">
                        {item.description}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {info.genres ? (
              <div className="space-y-2">
                <label htmlFor="song-genre" className="text-sm font-medium text-card-foreground">
                  Genere <span className="font-normal text-muted-foreground">(facoltativo)</span>
                </label>
                <select
                  id="song-genre"
                  value={genre}
                  onChange={(event) => setGenre(event.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Qualsiasi — lo descrivo io</option>
                  {AI_MUSIC_GENRES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="space-y-2">
              <label htmlFor="song-prompt" className="text-sm font-medium text-card-foreground">
                Descrizione
              </label>
              <Textarea
                id="song-prompt"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value.slice(0, AI_MUSIC_PROMPT_MAX))}
                placeholder={`Per esempio: ${info.placeholder}`}
                rows={5}
                maxLength={AI_MUSIC_PROMPT_MAX}
                aria-invalid={Boolean(errors.prompt)}
                aria-describedby="song-prompt-hint"
                className="min-h-32 resize-y rounded-xl bg-background text-base leading-7"
              />
              <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                <span id="song-prompt-hint">
                  {errors.prompt ? (
                    <span className="text-destructive">{errors.prompt}</span>
                  ) : (
                    'Atmosfera, ritmo, strumenti, voce. Non usare nomi di artisti reali.'
                  )}
                </span>
                <span aria-live="polite">
                  {prompt.length}/{AI_MUSIC_PROMPT_MAX}
                </span>
              </div>
            </div>

            {info.lyrics ? (
              <div className="space-y-2">
                <label htmlFor="song-lyrics" className="text-sm font-medium text-card-foreground">
                  Testo <span className="font-normal text-muted-foreground">(facoltativo)</span>
                </label>
                <Textarea
                  id="song-lyrics"
                  value={lyrics}
                  onChange={(event) => setLyrics(event.target.value.slice(0, AI_MUSIC_LYRICS_MAX))}
                  placeholder="Scrivi le tue strofe e il ritornello, oppure lascia vuoto e il testo lo scrive l’AI."
                  rows={6}
                  maxLength={AI_MUSIC_LYRICS_MAX}
                  aria-invalid={Boolean(errors.lyrics)}
                  className="resize-y rounded-xl bg-background leading-7"
                />
                {errors.lyrics ? <p className="text-xs text-destructive">{errors.lyrics}</p> : null}
              </div>
            ) : null}

            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span id="song-duration-label" className="font-medium text-card-foreground">
                  Durata
                </span>
                <span className="text-muted-foreground">{formatSeconds(duration)}</span>
              </div>
              <Slider
                aria-labelledby="song-duration-label"
                min={info.minSeconds}
                max={info.maxSeconds}
                step={info.maxSeconds > 60 ? 5 : 1}
                value={[duration]}
                onValueChange={([value]) => setDuration(value ?? info.defaultSeconds)}
              />
              {errors.durationSeconds ? (
                <p className="text-xs text-destructive">{errors.durationSeconds}</p>
              ) : null}
            </div>

            <Button type="submit" size="lg" disabled={!canCreate} className="w-full sm:w-auto">
              <Sparkles aria-hidden="true" className="size-4" />
              {submitting ? 'Creazione in corso…' : 'Crea'}
            </Button>
            {submitting ? (
              <p aria-live="polite" className="text-sm text-muted-foreground">
                Un brano lungo può richiedere fino a un paio di minuti. Resta su questa pagina.
              </p>
            ) : null}
          </form>

          <aside className="space-y-4 rounded-2xl border border-border bg-secondary/60 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <AudioLines aria-hidden="true" className="mt-1 size-5 shrink-0 text-primary" />
              <div className="w-full space-y-3">
                <h2 className="font-display text-lg font-semibold text-foreground">
                  Creazioni del mese
                </h2>
                {quota ? (
                  <>
                    <Progress
                      value={(quota.used / Math.max(1, quota.limit)) * 100}
                      aria-label="Creazioni usate"
                    />
                    <p className="text-sm leading-6 text-muted-foreground">
                      {quota.used} di {quota.limit} usate con {quota.planName}. Ne restano{' '}
                      {remaining}.
                    </p>
                    {remaining === 0 ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href="/piani">Più creazioni con un piano superiore</Link>
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Caricamento…</p>
                )}
              </div>
            </div>
            <div className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>
                Una creazione non riuscita non viene conteggiata. Eliminare un brano non restituisce
                la creazione del mese.
              </span>
            </div>
          </aside>
        </section>
      )}

      {library ? (
        <section aria-labelledby="created-songs-heading" className="space-y-4">
          <div className="flex items-center gap-3">
            <Music2 aria-hidden="true" className="size-5 text-primary" />
            <h2
              id="created-songs-heading"
              className="font-display text-xl font-semibold text-foreground"
            >
              I tuoi brani
            </h2>
          </div>
          {library.items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/70 p-6 text-sm leading-6 text-muted-foreground sm:p-8">
              Qui troverai i brani che crei. Inizia scegliendo un tipo e descrivendo la tua idea.
            </div>
          ) : (
            <ul className="space-y-3">
              {library.items.map((item) => (
                <li
                  key={item.id}
                  className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-card-foreground">{item.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatSeconds(item.durationSeconds)} ·{' '}
                        {new Date(item.createdAt).toLocaleDateString('it-IT')}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button asChild variant="outline" size="sm">
                        <a href={`${item.audioUrl}?download=1`} download>
                          <Download aria-hidden="true" className="size-4" />
                          Scarica
                        </a>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => remove(item)}
                        aria-label={`Elimina ${item.title}`}
                      >
                        <Trash2 aria-hidden="true" className="size-4" />
                      </Button>
                    </div>
                  </div>
                  {/* biome-ignore lint/a11y/useMediaCaption: generated music has no speech track to caption. */}
                  <audio controls preload="none" src={item.audioUrl} className="w-full" />
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
