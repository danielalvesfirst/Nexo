export const APP_TIMEZONE = 'America/Sao_Paulo';

export const nowIso = (): string => new Date().toISOString();

/** Data AAAA-MM-DD no fuso do app (o dia do usuário, não o do UTC). */
export function dateInZone(date: Date = new Date(), timeZone: string = APP_TIMEZONE): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Próximo updated_at: sempre maior que o anterior, mesmo com relógio atrasado ou duas edições no mesmo milissegundo. */
export function nextTimestamp(previous: string | null | undefined, nowTimestamp: string): string {
  const now = Date.parse(nowTimestamp);
  const prev = previous ? Date.parse(previous) : Number.NEGATIVE_INFINITY;
  return new Date(Math.max(now, prev + 1)).toISOString();
}
