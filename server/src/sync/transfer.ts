import { randomUUID } from 'node:crypto';
import { stmt } from '../db.ts';
import type { SqlDb } from '../db.ts';
import { applyOps } from './apply.ts';
import type { ApplyContext, PushOp, Row } from './apply.ts';
import type { Registry } from './registry.ts';

/** Formato do arquivo de backup em JSON (o app usa o mesmo formato para exportar e importar). */
export interface ExportFile {
  app: 'nexo';
  format_version: 1;
  exported_at: string;
  tables: Record<string, Row[]>;
}

/** Exporta tudo, inclusive registros com exclusão lógica (fidelidade total). */
export function exportAll(db: SqlDb, registry: Registry, userId: string, exportedAt: string): ExportFile {
  const tables: Record<string, Row[]> = {};
  for (const meta of registry.values()) {
    const rows = stmt(db, `SELECT * FROM "${meta.name}" WHERE user_id = ? ORDER BY id`).all(userId) as Row[];
    tables[meta.name] = rows.map((row) => {
      const { server_seq: _seq, ...record } = row;
      return record;
    });
  }
  return { app: 'nexo', format_version: 1, exported_at: exportedAt, tables };
}

export interface ImportSummary {
  applied: number;
  /** Já existia versão igual ou mais nova: mantida. */
  stale: number;
  rejected: number;
  /** Até 50 motivos de rejeição. */
  errors: { table: string; id: unknown; error: string }[];
}

/**
 * Importar mescla, não substitui: cada registro entra pela mesma regra do sync (vale o mais recente)
 * e nada é apagado. Não gera cópias de conflito, para restaurar um backup antigo não virar bagunça.
 */
export function importData(
  db: SqlDb,
  registry: Registry,
  ctx: ApplyContext,
  tables: Record<string, unknown[]>,
  validate?: (op: PushOp) => string | null,
): ImportSummary {
  const summary: ImportSummary = { applied: 0, stale: 0, rejected: 0, errors: [] };
  const fail = (table: string, id: unknown, error: string, count = 1) => {
    summary.rejected += count;
    if (summary.errors.length < 50) summary.errors.push({ table, id, error });
  };

  const ops: PushOp[] = [];
  for (const [table, rows] of Object.entries(tables)) {
    if (!registry.has(table)) {
      fail(table, null, `Tabela desconhecida: ${rows.length} registro(s) ignorado(s).`, rows.length);
      continue;
    }
    for (const row of rows) {
      if (typeof row !== 'object' || row === null || Array.isArray(row)) {
        fail(table, null, 'Registro inválido.');
        continue;
      }
      const { server_seq: _seq, ...record } = row as Row; // aceita arquivos que tragam server_seq
      ops.push({ op_id: randomUUID(), table, base_updated_at: null, record });
    }
  }

  const results = applyOps(db, registry, ctx, ops, { detectConflicts: false, recordOps: false, validate });
  results.forEach((r, i) => {
    const op = ops[i];
    if (r.status === 'applied') summary.applied += 1;
    else if (r.status === 'stale') summary.stale += 1;
    else fail(op.table, op.record.id, r.error ?? 'Rejeitado.');
  });
  return summary;
}
