// @polsia:user-owned — pannello /admin/email-offerte: scrivi un'offerta, guardane l'anteprima,
// scegli i destinatari e la data (ora italiana), poi salva come bozza, programma, invia subito o
// manda una prova a te stesso. Legge e scrive solo tramite /api/admin/offer-emails.
'use client';

import {
  CalendarClock,
  Copy,
  Mail,
  MailCheck,
  Pencil,
  RotateCw,
  Send,
  Trash2,
  UserMinus,
  Users,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ZodError } from 'zod';
import { AppSurface } from '@/components/custom/app-ui/app-shell';
import { PageHeader } from '@/components/custom/app-ui/page-header';
import { Panel } from '@/components/custom/app-ui/panel';
import { StatusBadge } from '@/components/custom/app-ui/status-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api-client';
import {
  OFFER_LIMITS,
  type OfferAudience,
  type OfferEmailCampaign,
  type OfferEmailInput,
  OfferEmailMutationSchema,
  type OfferEmailOverview,
  OfferEmailOverviewSchema,
  type OfferIntent,
  type OfferStatus,
} from '@/lib/contracts/offer-emails';
import { offerEmail } from '@/lib/email/templates';

const ENDPOINT = '/api/admin/offer-emails';
const POLL_MS = 15_000;

const EMPTY_FORM: OfferEmailInput = {
  title: '',
  subject: '',
  heading: '',
  body: '',
  ctaLabel: 'Scopri Premium',
  ctaUrl: 'https://www.solcomusic.online/piani',
  audience: 'free',
  scheduledAt: '',
};

const AUDIENCE_TEXT: Record<OfferAudience, { label: string; hint: string }> = {
  all: { label: 'Tutti gli iscritti', hint: 'Ogni account con e-mail verificata' },
  free: { label: 'Solo Free', hint: 'Chi non ha Premium attivo: ideale per le offerte' },
  premium: { label: 'Solo Premium', hint: 'Chi ha Premium attivo adesso' },
};

const STATUS_TEXT: Record<
  OfferStatus,
  { label: string; tone: 'neutral' | 'positive' | 'warning' | 'critical' | 'info' }
> = {
  draft: { label: 'Bozza', tone: 'neutral' },
  scheduled: { label: 'Programmata', tone: 'info' },
  sending: { label: 'In invio', tone: 'warning' },
  sent: { label: 'Inviata', tone: 'positive' },
  cancelled: { label: 'Annullata', tone: 'critical' },
};

const ERROR_CODE_TEXT: Record<string, string> = {
  unauthorized: 'La sessione è scaduta: accedi di nuovo.',
  forbidden: 'Serve un account amministratore con email verificata.',
  forbidden_origin: 'Richiesta rifiutata per sicurezza: ricarica la pagina e riprova.',
  session_unavailable: 'Non riesco a verificare la sessione in questo momento. Riprova tra poco.',
};

type ServerCause = { message?: unknown; error?: unknown; errors?: unknown };

function causeOf(error: unknown): ServerCause | null {
  return error instanceof Error && typeof error.cause === 'object' && error.cause !== null
    ? (error.cause as ServerCause)
    : null;
}

function failureMessage(error: unknown, fallback: string): string {
  if (error instanceof ZodError) return 'La risposta del server non è nel formato atteso.';
  if (error instanceof TypeError) return 'Connessione non riuscita: controlla la rete e riprova.';
  const cause = causeOf(error);
  if (typeof cause?.message === 'string' && cause.message.trim()) return cause.message.trim();
  const code = cause?.error;
  return typeof code === 'string' && Object.hasOwn(ERROR_CODE_TEXT, code)
    ? (ERROR_CODE_TEXT[code] ?? fallback)
    : fallback;
}

function serverFieldErrors(error: unknown): Record<string, string> {
  const errors = causeOf(error)?.errors;
  if (!errors || typeof errors !== 'object') return {};
  return Object.fromEntries(
    Object.entries(errors).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

const dateFormatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function formatDate(iso: string | null): string {
  return iso ? dateFormatter.format(new Date(iso)) : '—';
}

function toForm(item: OfferEmailCampaign, duplicate: boolean): OfferEmailInput {
  return {
    title: duplicate ? `${item.title} (copia)`.slice(0, OFFER_LIMITS.title) : item.title,
    subject: item.subject,
    heading: item.heading,
    body: item.body,
    ctaLabel: item.ctaLabel ?? '',
    ctaUrl: item.ctaUrl ?? '',
    audience: item.audience,
    scheduledAt: duplicate ? '' : (item.scheduledAtLocal ?? ''),
  };
}

type Confirm =
  | { kind: 'send_now'; item: OfferEmailCampaign }
  | { kind: 'cancel'; item: OfferEmailCampaign }
  | { kind: 'delete'; item: OfferEmailCampaign }
  | null;

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: OfferEmailOverview };

export function OfferEmailPlanner() {
  const [view, setView] = useState<ViewState>({ kind: 'loading' });
  const [form, setForm] = useState<OfferEmailInput>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const requestRef = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);

  const load = useCallback(async (quiet = false) => {
    const request = ++requestRef.current;
    if (!quiet) setView({ kind: 'loading' });
    try {
      const data = await apiFetch(ENDPOINT, { schema: OfferEmailOverviewSchema });
      if (request === requestRef.current) setView({ kind: 'ready', data });
    } catch (error) {
      if (request !== requestRef.current || quiet) return;
      setView({
        kind: 'error',
        message: failureMessage(error, 'Non riesco a leggere le offerte.'),
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sendingNow =
    view.kind === 'ready' && view.data.items.some((item) => item.status === 'sending');
  useEffect(() => {
    if (!sendingNow) return;
    const timer = window.setInterval(() => void load(true), POLL_MS);
    return () => window.clearInterval(timer);
  }, [sendingNow, load]);

  const preview = useMemo(
    () =>
      offerEmail({
        subject: form.subject || 'Oggetto dell’e-mail',
        heading: form.heading || 'Titolo dell’e-mail',
        body:
          form.body ||
          'Il testo dell’offerta apparirà qui. Lascia una riga vuota per andare a capo.',
        cta: form.ctaLabel && form.ctaUrl ? { label: form.ctaLabel, url: form.ctaUrl } : null,
        unsubscribeUrl: 'https://www.solcomusic.online/disiscrizione',
      }),
    [form],
  );

  const update = <K extends keyof OfferEmailInput>(key: K, value: OfferEmailInput[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const { [key]: _removed, ...rest } = current;
      return rest;
    });
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setErrors({});
  };

  const startEdit = (item: OfferEmailCampaign, duplicate: boolean) => {
    setForm(toForm(item, duplicate));
    setEditingId(duplicate ? null : item.id);
    setErrors({});
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const save = async (intent: OfferIntent) => {
    setBusy(`save:${intent}`);
    setErrors({});
    try {
      const result = editingId
        ? await apiFetch(`${ENDPOINT}/${editingId}`, {
            method: 'PATCH',
            body: JSON.stringify({ action: 'update', campaign: form, intent }),
            schema: OfferEmailMutationSchema,
          })
        : await apiFetch(ENDPOINT, {
            method: 'POST',
            body: JSON.stringify({ campaign: form, intent }),
            schema: OfferEmailMutationSchema,
          });
      toast.success(result.message);
      resetForm();
      await load(true);
    } catch (error) {
      const fieldErrors = serverFieldErrors(error);
      setErrors(fieldErrors);
      if (Object.keys(fieldErrors).length === 0) {
        toast.error(failureMessage(error, 'Salvataggio non riuscito.'));
      }
    } finally {
      setBusy(null);
    }
  };

  const act = async (item: OfferEmailCampaign, action: 'send_now' | 'cancel' | 'test') => {
    setBusy(`${action}:${item.id}`);
    try {
      const result = await apiFetch(`${ENDPOINT}/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
        schema: OfferEmailMutationSchema,
      });
      toast.success(result.message);
      if (editingId === item.id && action !== 'test') resetForm();
      await load(true);
    } catch (error) {
      toast.error(failureMessage(error, 'Operazione non riuscita.'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (item: OfferEmailCampaign) => {
    setBusy(`delete:${item.id}`);
    try {
      const result = await apiFetch(`${ENDPOINT}/${item.id}`, {
        method: 'DELETE',
        schema: OfferEmailMutationSchema,
      });
      toast.success(result.message);
      if (editingId === item.id) resetForm();
      await load(true);
    } catch (error) {
      toast.error(failureMessage(error, 'Eliminazione non riuscita.'));
    } finally {
      setBusy(null);
    }
  };

  const runConfirm = () => {
    if (!confirm) return;
    if (confirm.kind === 'delete') void remove(confirm.item);
    else void act(confirm.item, confirm.kind);
    setConfirm(null);
  };

  if (view.kind === 'loading') {
    return (
      <AppSurface>
        <PageHeader title="E-mail di offerta" />
        <div className="grid gap-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      </AppSurface>
    );
  }

  if (view.kind === 'error') {
    return (
      <AppSurface>
        <PageHeader title="E-mail di offerta" />
        <Alert variant="destructive">
          <AlertTitle>Offerte non disponibili</AlertTitle>
          <AlertDescription>{view.message}</AlertDescription>
        </Alert>
        <Button className="mt-4 h-11" onClick={() => void load()}>
          <RotateCw aria-hidden="true" /> Riprova
        </Button>
      </AppSurface>
    );
  }

  const { data } = view;
  const counts = data.audienceCounts;
  const saving = busy?.startsWith('save:') ?? false;
  const editingItem = editingId ? data.items.find((item) => item.id === editingId) : undefined;

  return (
    <AppSurface>
      <PageHeader
        title="E-mail di offerta"
        description="Programma offerte per gli utenti già registrati. Partono all’orario scelto (entro un’ora), a scaglioni, rispettando il limite giornaliero."
        actions={
          <Button variant="outline" className="h-11" onClick={() => void load()}>
            <RotateCw aria-hidden="true" /> Aggiorna
          </Button>
        }
      />

      {!data.canSend && (
        <Alert variant="destructive" className="mb-6">
          <AlertTitle>Invio bloccato</AlertTitle>
          <AlertDescription>
            Manca BETTER_AUTH_SECRET su Vercel: senza non posso firmare il link di disiscrizione,
            quindi nessuna offerta partirà.
          </AlertDescription>
        </Alert>
      )}

      <section aria-label="Numeri" className="mb-6 grid gap-3 sm:grid-cols-3">
        <Metric
          icon={Users}
          label="Raggiungibili"
          value={counts.all}
          hint="e-mail verificata, non disiscritti"
        />
        <Metric
          icon={UserMinus}
          label="Disiscritti"
          value={data.optedOut}
          hint="non ricevono offerte"
        />
        <Metric
          icon={MailCheck}
          label="Inviate oggi"
          value={`${data.sentToday} / ${data.dailyLimit}`}
          hint="limite giornaliero (ora italiana)"
        />
      </section>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Panel
          title={editingId ? 'Modifica offerta' : 'Nuova offerta'}
          description={
            editingItem
              ? `Stai modificando «${editingItem.title}».`
              : 'Scrivi l’e-mail: l’anteprima si aggiorna mentre scrivi.'
          }
          actions={
            editingId || form !== EMPTY_FORM ? (
              <Button variant="ghost" className="h-11" onClick={resetForm} disabled={saving}>
                {editingId ? 'Annulla modifica' : 'Svuota'}
              </Button>
            ) : null
          }
        >
          <form
            ref={formRef}
            className="grid scroll-mt-24 gap-5"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void save('schedule');
            }}
          >
            <Field
              id="offer-title"
              label="Nome interno"
              hint="Lo vedi solo tu."
              error={errors.title}
            >
              <Input
                id="offer-title"
                value={form.title}
                maxLength={OFFER_LIMITS.title}
                placeholder="Es. Black Friday −50% Premium"
                onChange={(event) => update('title', event.target.value)}
                aria-invalid={Boolean(errors.title)}
              />
            </Field>
            <Field id="offer-subject" label="Oggetto" error={errors.subject}>
              <Input
                id="offer-subject"
                value={form.subject}
                maxLength={OFFER_LIMITS.subject}
                placeholder="Es. Solo per te: Premium a metà prezzo"
                onChange={(event) => update('subject', event.target.value)}
                aria-invalid={Boolean(errors.subject)}
              />
            </Field>
            <Field id="offer-heading" label="Titolo dell’e-mail" error={errors.heading}>
              <Input
                id="offer-heading"
                value={form.heading}
                maxLength={OFFER_LIMITS.heading}
                onChange={(event) => update('heading', event.target.value)}
                aria-invalid={Boolean(errors.heading)}
              />
            </Field>
            <Field
              id="offer-body"
              label="Testo"
              hint="Lascia una riga vuota tra un paragrafo e l’altro."
              error={errors.body}
            >
              <Textarea
                id="offer-body"
                rows={7}
                value={form.body}
                maxLength={OFFER_LIMITS.body}
                onChange={(event) => update('body', event.target.value)}
                aria-invalid={Boolean(errors.body)}
              />
            </Field>
            <div className="grid gap-5 sm:grid-cols-[2fr_3fr]">
              <Field
                id="offer-cta-label"
                label="Testo del bottone"
                hint="Facoltativo."
                error={errors.ctaLabel}
              >
                <Input
                  id="offer-cta-label"
                  value={form.ctaLabel}
                  maxLength={OFFER_LIMITS.ctaLabel}
                  onChange={(event) => update('ctaLabel', event.target.value)}
                  aria-invalid={Boolean(errors.ctaLabel)}
                />
              </Field>
              <Field id="offer-cta-url" label="Link del bottone" error={errors.ctaUrl}>
                <Input
                  id="offer-cta-url"
                  type="url"
                  inputMode="url"
                  value={form.ctaUrl}
                  maxLength={OFFER_LIMITS.ctaUrl}
                  placeholder="https://"
                  onChange={(event) => update('ctaUrl', event.target.value)}
                  aria-invalid={Boolean(errors.ctaUrl)}
                />
              </Field>
            </div>

            <fieldset className="grid gap-2">
              <legend className="mb-2 font-medium text-sm">Destinatari</legend>
              <RadioGroup
                value={form.audience}
                onValueChange={(value) => update('audience', value as OfferAudience)}
                className="grid gap-2"
              >
                {(Object.keys(AUDIENCE_TEXT) as OfferAudience[]).map((audience) => (
                  <Label
                    key={audience}
                    htmlFor={`offer-audience-${audience}`}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
                  >
                    <RadioGroupItem id={`offer-audience-${audience}`} value={audience} />
                    <span className="grid flex-1 gap-0.5">
                      <span className="font-medium">{AUDIENCE_TEXT[audience].label}</span>
                      <span className="text-muted-foreground text-xs">
                        {AUDIENCE_TEXT[audience].hint}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{counts[audience]}</span>
                  </Label>
                ))}
              </RadioGroup>
            </fieldset>

            <Field
              id="offer-when"
              label="Data e ora di invio (ora italiana)"
              hint="Serve solo per «Programma». L’invio parte al primo giro orario dopo quest’ora."
              error={errors.scheduledAt}
            >
              <Input
                id="offer-when"
                type="datetime-local"
                value={form.scheduledAt}
                onChange={(event) => update('scheduledAt', event.target.value)}
                aria-invalid={Boolean(errors.scheduledAt)}
                className="sm:max-w-64"
              />
            </Field>

            <div className="flex flex-wrap gap-2 border-t pt-4">
              <Button type="submit" className="h-11" disabled={saving || !data.canSend}>
                <CalendarClock aria-hidden="true" />
                {busy === 'save:schedule' ? 'Salvo…' : 'Programma'}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={saving}
                onClick={() => void save('draft')}
              >
                {busy === 'save:draft' ? 'Salvo…' : 'Salva bozza'}
              </Button>
              {editingItem && (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11"
                  disabled={busy !== null || !data.canSend}
                  onClick={() => void act(editingItem, 'test')}
                >
                  <Mail aria-hidden="true" /> Prova a me (versione salvata)
                </Button>
              )}
            </div>
          </form>
        </Panel>

        <Panel title="Anteprima" description={`Oggetto: ${preview.subject}`}>
          <iframe
            title="Anteprima dell’e-mail"
            sandbox=""
            srcDoc={`<!doctype html><html><body style="margin:0;background:#ffffff;">${preview.html}</body></html>`}
            className="h-[560px] w-full rounded-md border bg-white"
          />
        </Panel>
      </div>

      <Panel title="Offerte" description="Le più recenti in alto.">
        {data.items.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground text-sm">
            Nessuna offerta ancora. Scrivi la prima qui sopra.
          </p>
        ) : (
          <ul className="grid gap-3">
            {data.items.map((item) => (
              <CampaignRow
                key={item.id}
                item={item}
                busy={busy}
                canSend={data.canSend}
                onEdit={() => startEdit(item, false)}
                onDuplicate={() => startEdit(item, true)}
                onTest={() => void act(item, 'test')}
                onConfirm={setConfirm}
              />
            ))}
          </ul>
        )}
      </Panel>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          {confirm && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{CONFIRM_TEXT[confirm.kind].title}</AlertDialogTitle>
                <AlertDialogDescription>
                  {confirm.kind === 'send_now'
                    ? `«${confirm.item.title}» partirà adesso verso circa ${counts[confirm.item.audience]} destinatari (${AUDIENCE_TEXT[confirm.item.audience].label.toLowerCase()}), a scaglioni ed entro il limite di ${data.dailyLimit} al giorno.`
                    : CONFIRM_TEXT[confirm.kind].description(confirm.item)}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="h-11">Indietro</AlertDialogCancel>
                <AlertDialogAction
                  className={
                    confirm.kind === 'send_now'
                      ? 'h-11'
                      : 'h-11 bg-destructive text-white hover:bg-destructive/90'
                  }
                  onClick={runConfirm}
                >
                  {CONFIRM_TEXT[confirm.kind].action}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </AppSurface>
  );
}

const CONFIRM_TEXT = {
  send_now: {
    title: 'Inviare adesso?',
    action: 'Invia ora',
    description: (_item: OfferEmailCampaign) => '',
  },
  cancel: {
    title: 'Annullare l’offerta?',
    action: 'Annulla offerta',
    description: (item: OfferEmailCampaign) =>
      item.status === 'sending'
        ? `Chi ha già ricevuto «${item.title}» la tiene; gli altri non la riceveranno.`
        : `«${item.title}» non partirà. Potrai duplicarla per riprogrammarla.`,
  },
  delete: {
    title: 'Eliminare l’offerta?',
    action: 'Elimina',
    description: (item: OfferEmailCampaign) =>
      `«${item.title}» sparirà dall’elenco. Non si annulla.`,
  },
} as const;

function Metric({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Users;
  label: string;
  value: number | string;
  hint: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2 text-muted-foreground text-sm">
        <Icon aria-hidden="true" className="size-4" /> {label}
      </div>
      <div className="mt-1 font-semibold text-2xl tabular-nums">{value}</div>
      <div className="text-muted-foreground text-xs">{hint}</div>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-muted-foreground text-xs">{hint}</p>
      ) : null}
    </div>
  );
}

function CampaignRow({
  item,
  busy,
  canSend,
  onEdit,
  onDuplicate,
  onTest,
  onConfirm,
}: {
  item: OfferEmailCampaign;
  busy: string | null;
  canSend: boolean;
  onEdit: () => void;
  onDuplicate: () => void;
  onTest: () => void;
  onConfirm: (confirm: Confirm) => void;
}) {
  const status = STATUS_TEXT[item.status];
  const { stats } = item;
  const done = stats.sent + stats.failed + stats.skipped;
  const editable = item.status === 'draft' || item.status === 'scheduled';
  const working = busy?.endsWith(`:${item.id}`) ?? false;

  const when =
    item.status === 'sent' || item.status === 'cancelled'
      ? `Conclusa ${formatDate(item.completedAt)}`
      : item.status === 'sending'
        ? `Partita ${formatDate(item.startedAt)}`
        : item.scheduledAt
          ? `Invio ${formatDate(item.scheduledAt)}`
          : 'Senza data';

  return (
    <li className="grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{item.title}</p>
          <p className="truncate text-muted-foreground text-sm">{item.subject}</p>
        </div>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      </div>
      <p className="text-muted-foreground text-sm">
        {AUDIENCE_TEXT[item.audience].label} · {when}
      </p>
      {stats.total > 0 && (
        <div className="grid content-start gap-1.5">
          <Progress
            value={(done / stats.total) * 100}
            aria-label={`${stats.sent} inviate su ${stats.total}`}
          />
          <p className="text-muted-foreground text-xs tabular-nums">
            {stats.sent} inviate su {stats.total}
            {stats.pending > 0 && ` · ${stats.pending} in attesa`}
            {stats.failed > 0 && ` · ${stats.failed} non riuscite`}
            {stats.skipped > 0 && ` · ${stats.skipped} saltate`}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {editable && (
          <>
            <Button
              size="sm"
              className="h-11 md:h-9"
              disabled={working || !canSend}
              onClick={() => onConfirm({ kind: 'send_now', item })}
            >
              <Send aria-hidden="true" /> Invia ora
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-11 md:h-9"
              disabled={working}
              onClick={onEdit}
            >
              <Pencil aria-hidden="true" /> Modifica
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant="outline"
          className="h-11 md:h-9"
          disabled={working || !canSend}
          onClick={onTest}
        >
          <Mail aria-hidden="true" /> {busy === `test:${item.id}` ? 'Invio prova…' : 'Prova a me'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-11 md:h-9"
          disabled={working}
          onClick={onDuplicate}
        >
          <Copy aria-hidden="true" /> Duplica
        </Button>
        {(item.status === 'scheduled' || item.status === 'sending') && (
          <Button
            size="sm"
            variant="ghost"
            className="h-11 text-destructive md:h-9"
            disabled={working}
            onClick={() => onConfirm({ kind: 'cancel', item })}
          >
            <XCircle aria-hidden="true" /> Annulla
          </Button>
        )}
        {(item.status === 'draft' || item.status === 'cancelled') && (
          <Button
            size="sm"
            variant="ghost"
            className="h-11 text-destructive md:h-9"
            disabled={working}
            onClick={() => onConfirm({ kind: 'delete', item })}
          >
            <Trash2 aria-hidden="true" /> Elimina
          </Button>
        )}
      </div>
    </li>
  );
}
