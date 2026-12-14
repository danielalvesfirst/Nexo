export const INBOX_MAX_LENGTH = 500;

/** Texto da captura rápida → título da tarefa. Devolve null se não sobrou nada. */
export function normalizeTitle(raw: string): string | null {
  const title = raw.replace(/\s+/g, ' ').trim().slice(0, INBOX_MAX_LENGTH);
  return title === '' ? null : title;
}
