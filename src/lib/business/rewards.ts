// @polsia:user-owned — il giorno di calendario in Italia, usato dai contatori giornalieri. (Qui
// stavano le regole dei «Premi Solco», tolti: i Premium già regalati restano fino alla scadenza.)

const TIME_ZONE = 'Europe/Rome';

/** Giorno di calendario in Italia (YYYY-MM-DD). */
export function romeDay(now: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
