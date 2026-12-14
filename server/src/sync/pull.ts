import { stmt } from '../db.ts';
import type { SqlDb } from '../db.ts';
import type { Row } from './apply.ts';
import type { Registry } from './registry.ts';

export interface Change {
  table: string;
  /** server_seq desta gravação (o cursor do pull). */
  seq: number;
  /** O registro completo, sem server_seq: o mesmo formato que o push aceita. */
  record: Row;
}

export interface PullResult {
  changes: Change[];
  /** Guarde este valor e mande como `since` na próxima chamada. */
  next_cursor: number;
  has_more: boolean;
  /** Último server_seq do servidor. Se for MENOR que o seu cursor, o servidor foi restaurado de um backup. */
  last_seq: number;
}

export function lastSeq(db: SqlDb, userId: string): number {
  const row = stmt(db, 'SELECT last_seq FROM sync_state WHERE user_id = ?').get(userId) as { last_seq: number } | undefined;
  return row ? Number(row.last_seq) : 0;
}

/**
 * Tudo que foi gravado depois do cursor, de todas as tabelas, em ordem de server_seq.
 * O cursor é do servidor (não o updated_at do aparelho), então uma edição feita offline que chega
 * tarde nunca fica "no passado" de quem já sincronizou.
 */
export function pullChanges(db: SqlDb, registry: Registry, userId: string, since: number, limit: number): PullResult {
  const all: Change[] = [];
  for (const meta of registry.values()) {
    // limit + 1 por tabela: basta para saber se existe mais além desta página
    const rows = stmt(
      db,
      `SELECT * FROM "${meta.name}" WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?`,
    ).all(userId, since, limit + 1) as Row[];
    for (const row of rows) {
      const { server_seq: seq, ...record } = row;
      all.push({ table: meta.name, seq: Number(seq), record });
    }
  }
  all.sort((a, b) => a.seq - b.seq);
  const hasMore = all.length > limit;
  const changes = hasMore ? all.slice(0, limit) : all;
  const last = changes[changes.length - 1];
  return {
    changes,
    next_cursor: last ? last.seq : since,
    has_more: hasMore,
    last_seq: lastSeq(db, userId),
  };
}
