// Validadores de formato, puros e sem dependências (usados pelo núcleo de sync e pelo Zod).

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const nowIso = (): string => new Date().toISOString();

export function isUuid(s: unknown): s is string {
  return typeof s === 'string' && UUID_RE.test(s);
}

/** YYYY-MM-DDTHH:MM:SS.sssZ de um instante que existe (o formato de Date.toISOString()). */
export function isIsoDatetime(s: unknown): s is string {
  if (typeof s !== 'string' || !DATETIME_RE.test(s)) return false;
  const t = Date.parse(s);
  return !Number.isNaN(t) && new Date(t).toISOString() === s;
}

/** YYYY-MM-DD de um dia que existe (recusa 2026-02-30). */
export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00.000Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s);
}
