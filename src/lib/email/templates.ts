// @polsia:user-owned — your email templates. Edit, add, or delete freely.
// Each template returns { subject, html, text }; send it via the framework transport:
//   import { sendEmail } from '@/lib/email/send';
//   import { welcomeEmail } from '@/lib/email/templates';
//   await sendEmail({ to: user.email, ...welcomeEmail({ name: user.name }) });
// renderEmail() is a plain inline-styled shell — email clients drop <style>/<link>, so style inline.
// renderEmail() auto-escapes its heading/body/cta/footer, so pass RAW values (don't escapeHtml() them
// first — that double-escapes). escapeHtml() is only for when you hand-build an html string yourself.

/** Subject + rendered bodies — spread into sendEmail({ to, ... }). */
export interface EmailContent {
  subject: string;
  html: string;
  text?: string;
}

export interface RenderEmailOptions {
  heading: string;
  /** Body paragraphs (plain text; escaped for you). */
  body: string[];
  /** Optional call-to-action button. */
  cta?: { label: string; url: string };
  /** Optional footer line under the divider. */
  footer?: string;
}

/** Escape a value for safe interpolation into an HTML attribute or text node. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Wrap content in a minimal, inline-styled email shell. Restyle to match the brand. */
export function renderEmail(options: RenderEmailOptions): { html: string; text: string } {
  const paragraphs = options.body
    .map(
      (line) =>
        `<p style="margin:0 0 16px;color:#333333;font-size:15px;line-height:1.6;">${escapeHtml(line)}</p>`,
    )
    .join('');
  const button = options.cta
    ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(options.cta.url)}" style="display:inline-block;padding:10px 20px;background:#111111;color:#ffffff;text-decoration:none;font-size:15px;">${escapeHtml(options.cta.label)}</a></p>`
    : '';
  const footer = options.footer
    ? `<div style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e5e5;color:#999999;font-size:12px;">${escapeHtml(options.footer)}</div>`
    : '';
  const html = [
    '<div style="max-width:560px;margin:0 auto;padding:24px;font-family:Arial,Helvetica,sans-serif;">',
    `<h1 style="margin:0 0 16px;color:#111111;font-size:22px;">${escapeHtml(options.heading)}</h1>`,
    paragraphs,
    button,
    footer,
    '</div>',
  ].join('');
  const text = [
    options.heading,
    '',
    ...options.body,
    ...(options.cta ? ['', `${options.cta.label}: ${options.cta.url}`] : []),
    ...(options.footer ? ['', options.footer] : []),
  ].join('\n');
  return { html, text };
}

// ─── Example templates — edit / add / remove to fit the app ───

/**
 * Email di benvenuto per un nuovo account Solco (in italiano). Come l'email di verifica, NON contiene
 * mai il nome: è scelto da chi si registra (anche da un estraneo con l'indirizzo di qualcun altro) e
 * finirebbe in un'email firmata Solco. Il CTA porta all'app; `appUrl` è l'origine pubblica del sito.
 */
export function welcomeEmail(input: { appUrl: string }): EmailContent {
  const { html, text } = renderEmail({
    heading: 'Benvenuto su Solco',
    body: [
      'Ciao, e grazie per esserti registrato su Solco: musica, radio dal vivo e podcast gratis in un unico player.',
      'Da dove iniziare: cerca un brano, apri le classifiche, accendi una radio dal mondo o salva la tua prima playlist in Libreria.',
      'Vuoi ascoltare anche senza connessione? Installa Solco come app su Android e iPhone.',
    ],
    cta: { label: 'Apri Solco', url: input.appUrl },
    footer:
      'Hai ricevuto questa email perché è stato creato un account su Solco con questo indirizzo. Ogni ascolto lascia un solco.',
  });
  return { subject: 'Benvenuto su Solco 🎵', html, text };
}

/** Generic notification email. */
export function notificationEmail(input: {
  subject: string;
  title: string;
  lines: string[];
  cta?: { label: string; url: string };
}): EmailContent {
  const { html, text } = renderEmail({ heading: input.title, body: input.lines, cta: input.cta });
  return { subject: input.subject, html, text };
}

/** Paragrafi del testo di un'offerta: separati da una o più righe vuote, spazi compattati. */
export function offerParagraphs(body: string): string[] {
  return body
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
}

/**
 * E-mail di offerta (planner /admin/email-offerte) a un utente registrato. Come la welcome, NON
 * contiene il nome scelto dall'utente. In fondo c'è SEMPRE il link per non ricevere più offerte:
 * senza `unsubscribeUrl` l'e-mail non si costruisce (il server non invia offerte senza link).
 * Si usa anche nel browser per l'anteprima del pannello (nessuna dipendenza server).
 */
export function offerEmail(input: {
  subject: string;
  heading: string;
  body: string;
  cta?: { label: string; url: string } | null;
  unsubscribeUrl: string;
}): EmailContent {
  const { html, text } = renderEmail({
    heading: input.heading,
    body: offerParagraphs(input.body),
    ...(input.cta ? { cta: input.cta } : {}),
  });
  const notice =
    'Ricevi questa e-mail perché hai un account su Solco. Non vuoi più ricevere offerte?';
  const unsubscribeHtml = `<div style="max-width:560px;margin:0 auto;padding:0 24px 24px;font-family:Arial,Helvetica,sans-serif;color:#999999;font-size:12px;line-height:1.5;border-top:1px solid #e5e5e5;padding-top:16px;">${escapeHtml(notice)} <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#666666;text-decoration:underline;">Disiscriviti con un clic</a>.</div>`;
  return {
    subject: input.subject,
    html: `${html}${unsubscribeHtml}`,
    text: `${text}\n\n${notice}\nDisiscriviti: ${input.unsubscribeUrl}`,
  };
}
