import { nextTimestamp } from './time.ts';
import type { SyncRecord } from '../services/sync/types.ts';

/** Quem está escrevendo: usado para carimbar user_id, device_id e as datas. */
export interface RecordContext {
  userId: string;
  deviceId: string;
  now: () => string;
  newId: () => string;
}

/** Versão mais recente vence; no empate de updated_at, o maior device_id (mesma regra do servidor). */
export function compareVersions(a: { updated_at: string; device_id: string }, b: { updated_at: string; device_id: string }): number {
  if (a.updated_at !== b.updated_at) return a.updated_at < b.updated_at ? -1 : 1;
  if (a.device_id !== b.device_id) return a.device_id < b.device_id ? -1 : 1;
  return 0;
}

export function createRecord<F extends Record<string, unknown>>(ctx: RecordContext, fields: F): SyncRecord & F {
  const ts = ctx.now();
  return {
    id: ctx.newId(), user_id: ctx.userId, created_at: ts, updated_at: ts, deleted_at: null, device_id: ctx.deviceId,
    ...fields,
  } as SyncRecord & F;
}

export function updateRecord<R extends SyncRecord>(ctx: RecordContext, record: R, changes: Partial<R>): R {
  return {
    ...record, ...changes,
    updated_at: nextTimestamp(record.updated_at, ctx.now()),
    device_id: ctx.deviceId,
  };
}

/** Exclusão lógica: nada é apagado de verdade. */
export function deleteRecord<R extends SyncRecord>(ctx: RecordContext, record: R): R {
  const ts = nextTimestamp(record.updated_at, ctx.now());
  return { ...record, deleted_at: ts, updated_at: ts, device_id: ctx.deviceId };
}

/**
 * Só os campos que de fato mudam. Gravar "a mesma coisa" não pode contar como edição: atualizaria o
 * updated_at e, pela regra "vale a mais recente", poderia atropelar uma edição real feita em outro aparelho.
 */
export function changedFields<R extends SyncRecord>(current: R, changes: Partial<R>): Partial<R> {
  const out: Partial<R> = {};
  for (const key of Object.keys(changes) as (keyof R)[]) {
    if (changes[key] !== current[key]) out[key] = changes[key];
  }
  return out;
}
