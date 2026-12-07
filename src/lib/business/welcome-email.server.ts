// @polsia:user-owned — email di benvenuto transazionale di Solco. Parte UNA sola volta per utente,
// solo verso un indirizzo reale e verificato, e non blocca mai la registrazione (ogni errore viene
// ingoiato). È agganciata agli hook di better-auth in @/lib/auth-config (user.create.after /
// user.update.after), così copre sia la registrazione con email+password (invio alla verifica) sia
// quella con Google/Apple (email già verificata alla creazione).
//
// Perché transazionale e non "campagna": questa email risponde a un'azione dell'utente (ha appena
// creato e confermato il suo account), quindi è lecita e attesa. NON è invio massivo: nessuna lista,
// nessun indirizzo raccolto senza consenso. Il proxy email applica comunque un tetto agli invii "a
// freddo"; qui il limite forte è il registro WelcomeEmailLog (una riga per utente = già inviata).
import 'server-only';
import { isPhoneAccountEmail } from '@/lib/business/phone-auth';
import { prisma } from '@/lib/db';
import { sendEmail } from '@/lib/email/send';
import { welcomeEmail } from '@/lib/email/templates';
import { siteUrl } from '@/lib/site';

/** L'utente minimo che serve: quanto passano gli hook di better-auth. */
export interface WelcomeEmailUser {
  id: string;
  email: string;
  emailVerified?: boolean | null;
}

/**
 * Invia la welcome email una sola volta per utente. Esce in silenzio quando:
 *  - l'indirizzo manca o è quello provvisorio di un account creato col telefono (`*.invalid`);
 *  - l'email non è ancora verificata (la welcome arriverà quando lo sarà, via update.after);
 *  - una riga in WelcomeEmailLog esiste già (già inviata).
 * Il marcatore si scrive PRIMA dell'invio per evitare doppioni in caso di hook concorrenti; se
 * l'invio poi fallisce o il destinatario è soppresso, il marcatore viene rimosso così un evento
 * successivo (es. una nuova verifica) può riprovare.
 */
export async function sendWelcomeEmailOnce(user: WelcomeEmailUser): Promise<void> {
  const email = user.email?.trim();
  if (!email || isPhoneAccountEmail(email)) return;
  if (user.emailVerified !== true) return;

  // Rivendica l'invio in modo atomico: createMany + skipDuplicates non fa nulla se la riga c'è già.
  let claimed = false;
  try {
    const res = await prisma.welcomeEmailLog.createMany({
      data: [{ userId: user.id }],
      skipDuplicates: true,
    });
    claimed = res.count > 0;
  } catch {
    // DB non raggiungibile: non bloccare l'autenticazione, riprova a un evento futuro.
    return;
  }
  if (!claimed) return;

  try {
    const result = await sendEmail({ to: email, ...welcomeEmail({ appUrl: siteUrl }) });
    // Il proxy può accettare la chiamata senza inviare nulla a un destinatario soppresso
    // (disiscritto/bounce): libera il marcatore così non resta "inviata" senza esserlo.
    if (!result.id) {
      await prisma.welcomeEmailLog
        .deleteMany({ where: { userId: user.id } })
        .catch(() => undefined);
    }
  } catch {
    await prisma.welcomeEmailLog.deleteMany({ where: { userId: user.id } }).catch(() => undefined);
  }
}
