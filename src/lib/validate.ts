// Mesmos critérios do servidor (server/src/lib/formats.ts): o app confere antes de mandar.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID_RE.test(s);

export function isIsoDatetime(s: unknown): s is string {
  if (typeof s !== 'string' || !DATETIME_RE.test(s)) return false;
  const t = Date.parse(s);
  return !Number.isNaN(t) && new Date(t).toISOString() === s;
}
