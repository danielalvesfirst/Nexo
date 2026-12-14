import { compareVersions } from '../../lib/records.ts';
import { isIsoDatetime } from '../../lib/validate.ts';
import type { SyncRecord } from '../../services/sync/types.ts';
import { SYNC_TABLES, isTableName } from '../../types/tables.ts';
import type { TableName } from '../../types/tables.ts';

/** Arquivo de backup. É o mesmo formato que o servidor exporta e importa (GET/POST /api/backup/...). */
export interface BackupFile {
  app: 'nexo';
  format_version: 1;
  exported_at: string;
  tables: Record<string, unknown[]>;
}

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function buildBackup(tables: Partial<Record<TableName, SyncRecord[]>>, exportedAt: string): BackupFile {
  const out: Record<string, unknown[]> = {};
  for (const table of SYNC_TABLES) out[table] = tables[table] ?? [];
  return { app: 'nexo', format_version: 1, exported_at: exportedAt, tables: out };
}

/** Lê o texto do arquivo. Se não for um backup do NEXO, explica o motivo em vez de falhar calado. */
export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError('Esse arquivo não é um JSON válido.');
  }
  if (!isObject(data) || data.app !== 'nexo') throw new BackupError('Esse arquivo não parece ser um backup do NEXO.');
  if (data.format_version !== 1) throw new BackupError(`Esse backup tem uma versão (${String(data.format_version)}) que este app não conhece. Atualize o app.`);
  if (!isObject(data.tables)) throw new BackupError('O backup está sem a lista de tabelas.');
  return data as unknown as BackupFile;
}

export interface ImportPlan {
  toWrite: { table: TableName; record: SyncRecord }[];
  /** Já havia aqui uma versão igual ou mais nova. */
  keptLocal: number;
  invalid: { table: string; id: unknown; reason: string }[];
  unknownTables: string[];
}

function checkRecord(row: unknown): string | null {
  if (!isObject(row)) return 'não é um registro';
  if (typeof row.id !== 'string' || row.id === '') return 'sem id';
  if (typeof row.device_id !== 'string' || row.device_id === '') return 'sem device_id';
  if (!isIsoDatetime(row.created_at)) return 'created_at inválido';
  if (!isIsoDatetime(row.updated_at)) return 'updated_at inválido';
  if (row.deleted_at !== null && !isIsoDatetime(row.deleted_at)) return 'deleted_at inválido';
  return null;
}

/**
 * Importar MESCLA: entra o que é novo ou mais recente que a versão local; nada é apagado.
 * Os registros ficam como donos o usuário atual (o backup pode ter vindo de outra instalação).
 */
export function planImport(
  backup: BackupFile,
  userId: string,
  local: Record<TableName, Map<string, SyncRecord>>,
): ImportPlan {
  const plan: ImportPlan = { toWrite: [], keptLocal: 0, invalid: [], unknownTables: [] };
  for (const [name, rows] of Object.entries(backup.tables)) {
    if (!isTableName(name)) {
      plan.unknownTables.push(name);
      continue;
    }
    if (!Array.isArray(rows)) {
      plan.invalid.push({ table: name, id: null, reason: 'a tabela não é uma lista' });
      continue;
    }
    for (const row of rows) {
      const problem = checkRecord(row);
      if (problem) {
        plan.invalid.push({ table: name, id: isObject(row) ? row.id : null, reason: problem });
        continue;
      }
      const record = { ...(row as SyncRecord), user_id: userId };
      const existing = local[name].get(record.id);
      if (existing && compareVersions(record, existing) <= 0) plan.keptLocal += 1;
      else plan.toWrite.push({ table: name, record });
    }
  }
  return plan;
}
