// Datas sem hora (AAAA-MM-DD): contas feitas em UTC, para o dia nunca mudar por causa do fuso.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const toMs = (d: string): number => Date.parse(`${d}T00:00:00.000Z`);

export function isDate(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const t = toMs(s);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s);
}

export const addDays = (d: string, n: number): string => new Date(toMs(d) + n * 86_400_000).toISOString().slice(0, 10);
/** Quantos dias de `from` até `to` (negativo se `to` é antes). */
export const diffDays = (from: string, to: string): number => Math.round((toMs(to) - toMs(from)) / 86_400_000);
/** 0 = domingo ... 6 = sábado. */
export const weekdayOf = (d: string): number => new Date(toMs(d)).getUTCDay();

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Soma meses; se o dia não existir no mês de destino (31 de abril), vai para o último dia do mês. */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number);
  const index = y * 12 + (m - 1) + n;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const dd = Math.min(day, daysInMonth(year, month));
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

const noon = (d: string) => new Date(toMs(d) + 12 * 3_600_000);
const pt = (options: Intl.DateTimeFormatOptions, d: string) => new Intl.DateTimeFormat('pt-BR', { ...options, timeZone: 'UTC' }).format(noon(d));

export function weekdayShort(d: string): string {
  return pt({ weekday: 'short' }, d).replace('.', '');
}

/** "30 nov" (com o ano se não for o ano de `today`). */
export function formatShortDate(d: string, today: string): string {
  const text = `${Number(d.slice(8, 10))} ${pt({ month: 'short' }, d).replace('.', '')}`;
  return d.slice(0, 4) === today.slice(0, 4) ? text : `${text} ${d.slice(0, 4)}`;
}

export type DueTone = 'overdue' | 'today' | 'soon' | 'normal';

/** Como o prazo aparece na lista: "Hoje", "Amanhã", "ter", "há 3 dias"... com o tom para colorir. */
export function formatDueLabel(due: string, today: string): { text: string; tone: DueTone } {
  const diff = diffDays(today, due);
  if (diff < -1) return { text: `há ${-diff} dias`, tone: 'overdue' };
  if (diff === -1) return { text: 'Ontem', tone: 'overdue' };
  if (diff === 0) return { text: 'Hoje', tone: 'today' };
  if (diff === 1) return { text: 'Amanhã', tone: 'soon' };
  if (diff <= 6) return { text: weekdayShort(due), tone: 'soon' };
  return { text: formatShortDate(due, today), tone: 'normal' };
}
