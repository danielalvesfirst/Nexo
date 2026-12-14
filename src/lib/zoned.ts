import { dateInZone, APP_TIMEZONE } from './time.ts';

/** Quantos minutos o relógio de `timeZone` está à frente do UTC naquele instante (leva o horário de verão em conta). */
function offsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return (Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - utcMs) / 60_000;
}

/** "2026-11-28" + "09:00" no fuso do app → instante UTC em ISO. */
export function zonedToUtcIso(date: string, time: string, timeZone: string = APP_TIMEZONE): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = offsetMinutes(guess, timeZone);
  let utc = guess - first * 60_000;
  const second = offsetMinutes(utc, timeZone);
  if (second !== first) utc = guess - second * 60_000; // atravessou uma troca de horário de verão
  return new Date(utc).toISOString();
}

/** Instante UTC → data e hora (HH:mm) no fuso do app. */
export function utcIsoToZoned(iso: string, timeZone: string = APP_TIMEZONE): { date: string; time: string } {
  const instant = new Date(iso);
  const time = new Intl.DateTimeFormat('sv-SE', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(instant);
  return { date: dateInZone(instant, timeZone), time };
}
