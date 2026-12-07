// @polsia:user-owned — regole pure del planner delle e-mail di offerta (nessun accesso a DB o rete):
// conversione tra ora italiana del modulo e istante UTC, controllo della data di invio.
import { LOCAL_DATE_TIME } from '@/lib/contracts/offer-emails';

const TIME_ZONE = 'Europe/Rome';

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function romeParts(date: Date) {
  const parts: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(date)) parts[part.type] = part.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Differenza (ms) tra l'ora italiana e UTC in quell'istante: +1 h d'inverno, +2 h d'estate. */
function romeOffsetMs(date: Date): number {
  const p = romeParts(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** "YYYY-MM-DDTHH:mm" in ora italiana per un istante (valore per <input type="datetime-local">). */
export function dateToRomeLocal(date: Date): string {
  const p = romeParts(date);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** L'istante corrispondente a "YYYY-MM-DDTHH:mm" letto come ora italiana; null se non valido. */
export function romeLocalToDate(local: string): Date | null {
  if (!LOCAL_DATE_TIME.test(local)) return null;
  const [datePart = '', timePart = ''] = local.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);
  if (!year || !month || !day || hour === undefined || minute === undefined) return null;
  if (month > 12 || day > 31 || hour > 23 || minute > 59) return null;
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(guess);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  // Due passaggi bastano anche vicino al cambio dell'ora legale.
  let ts = guess - romeOffsetMs(new Date(guess));
  ts = guess - romeOffsetMs(new Date(ts));
  return new Date(ts);
}

/** Mezzanotte italiana del giorno di `now`: inizio del conteggio del limite giornaliero. */
export function romeMidnight(now: Date): Date {
  const local = dateToRomeLocal(now);
  return romeLocalToDate(`${local.slice(0, 10)}T00:00`) ?? now;
}

/** Tolleranza per chi programma "adesso" e invia il modulo qualche secondo dopo. */
export const SCHEDULE_PAST_TOLERANCE_MS = 5 * 60 * 1000;

export type ScheduleCheck = { ok: true; at: Date | null } | { ok: false; message: string };

/**
 * Controlla la data scelta: per "Programma" serve una data non passata; per la bozza è facoltativa
 * (si conserva così com'è, anche se passata, e si ricontrolla quando la si programma).
 */
export function checkSchedule(
  local: string,
  intent: 'draft' | 'schedule',
  now: Date,
): ScheduleCheck {
  if (!local) {
    return intent === 'schedule'
      ? { ok: false, message: 'Scegli data e ora di invio.' }
      : { ok: true, at: null };
  }
  const at = romeLocalToDate(local);
  if (!at) return { ok: false, message: 'Data e ora non valide.' };
  if (intent === 'schedule' && at.getTime() < now.getTime() - SCHEDULE_PAST_TOLERANCE_MS) {
    return { ok: false, message: 'La data è già passata: scegline una futura o usa «Invia ora».' };
  }
  return { ok: true, at };
}
