import { SYNC_TABLES } from '../../types/tables.ts';
import type { TableName } from '../../types/tables.ts';
import type { SyncStore } from '../../services/sync/store.ts';
import type { SyncRecord } from '../../services/sync/types.ts';
import { buildBackup, parseBackup, planImport } from './domain.ts';
import type { BackupFile } from './domain.ts';

/** Tudo que existe neste aparelho, inclusive o que ainda não sincronizou e o que foi removido. */
export async function exportBackup(store: SyncStore, exportedAt: string): Promise<BackupFile> {
  const tables: Partial<Record<TableName, SyncRecord[]>> = {};
  for (const table of SYNC_TABLES) tables[table] = await store.all(table);
  return buildBackup(tables, exportedAt);
}

export interface ImportSummary {
  imported: number;
  keptLocal: number;
  invalid: number;
  /** Primeiros motivos de registros ignorados, para o usuário ver. */
  invalidSamples: string[];
  unknownTables: string[];
}

/** Importa mesclando. O que entra vai para a fila de sincronização como qualquer outra edição. */
export async function importBackup(store: SyncStore, userId: string, text: string): Promise<ImportSummary> {
  const backup = parseBackup(text);
  const local = {} as Record<TableName, Map<string, SyncRecord>>;
  for (const table of SYNC_TABLES) local[table] = new Map((await store.all(table)).map((r) => [r.id, r] as const));
  const plan = planImport(backup, userId, local);
  if (plan.toWrite.length > 0) await store.write(plan.toWrite);
  return {
    imported: plan.toWrite.length,
    keptLocal: plan.keptLocal,
    invalid: plan.invalid.length,
    invalidSamples: plan.invalid.slice(0, 5).map((i) => `${i.table}: ${i.reason}`),
    unknownTables: plan.unknownTables,
  };
}
