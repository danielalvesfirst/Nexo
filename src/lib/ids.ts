import { sha1 } from './sha1.ts';

/** Namespace fixo do NEXO para UUID v5. Idêntico ao do servidor (server/src/lib/uuid.ts). */
export const NEXO_NAMESPACE = '6e4f1a52-3c0b-5d7e-9a18-2b5c7d9e0f13';

const randomBytes = (n: number): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(n));

function format(b: Uint8Array): string {
  const x = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

let lastMs = 0;
let counter = 0;

/** UUID v7 (RFC 9562): 48 bits de milissegundos + aleatório. Crescente neste aparelho, mesmo no mesmo milissegundo. */
export function uuidV7(nowMs: number = Date.now(), rand: (n: number) => Uint8Array = randomBytes): string {
  if (nowMs > lastMs) {
    lastMs = nowMs;
    counter = ((rand(2)[0] << 8) | rand(2)[1]) & 0x7ff; // começa baixo, com folga para incrementar
  } else {
    counter += 1;
    if (counter > 0xfff) {
      lastMs += 1;
      counter = 0;
    }
  }
  const b = new Uint8Array(16);
  let t = lastMs;
  for (let i = 5; i >= 0; i--) {
    b[i] = t % 256;
    t = Math.floor(t / 256);
  }
  b[6] = 0x70 | (counter >> 8);
  b[7] = counter & 0xff;
  b.set(rand(8), 8);
  b[8] = 0x80 | (b[8] & 0x3f);
  return format(b);
}

/** UUID v5 (RFC 4122): mesmo nome, mesmo id, em qualquer aparelho. */
export function uuidV5(name: string, namespace: string = NEXO_NAMESPACE): string {
  const ns = new Uint8Array(16);
  const hex = namespace.replace(/-/g, '');
  for (let i = 0; i < 16; i++) ns[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  const nameBytes = new TextEncoder().encode(name);
  const input = new Uint8Array(16 + nameBytes.length);
  input.set(ns);
  input.set(nameBytes, 16);
  const h = sha1(input).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  return format(h);
}

// Ids determinísticos dos registros definidos por chave natural: dois aparelhos que criarem
// "o mesmo" registro offline chegam ao mesmo id e convergem para uma linha só.
export const taskTagId = (taskId: string, tagId: string) => uuidV5(`task_tag:${taskId}:${tagId}`);
export const habitEntryId = (habitId: string, date: string) => uuidV5(`habit_entry:${habitId}:${date}`);
export const eventExceptionId = (eventId: string, originalStart: string) =>
  uuidV5(`event_exception:${eventId}:${originalStart}`);
export const goalLinkId = (goalId: string, targetType: string, targetId: string) =>
  uuidV5(`goal_link:${goalId}:${targetType}:${targetId}`);
export const noteLinkId = (noteId: string, targetType: string, targetId: string) =>
  uuidV5(`note_link:${noteId}:${targetType}:${targetId}`);

/** A próxima tarefa de uma tarefa que se repete: mesmo id em qualquer aparelho, então concluir offline em dois lugares não duplica. */
export const nextTaskId = (taskId: string) => uuidV5(`task_next:${taskId}`);
export const nextSubtaskId = (nextTaskIdValue: string, fromSubtaskId: string) => uuidV5(`task_next_subtask:${nextTaskIdValue}:${fromSubtaskId}`);
/** Um aviso por alvo e antecedência: marcar de novo reaproveita o mesmo registro. */
export const reminderId = (targetType: string, targetId: string, offsetMinutes: number) =>
  uuidV5(`reminder:${targetType}:${targetId}:${offsetMinutes}`);
