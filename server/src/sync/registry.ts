import type { SqlDb } from '../db.ts';

/** As 20 tabelas de dados sincronizadas (as mesmas do modelo da especificação). */
export const SYNC_TABLES = [
  'projects', 'tasks', 'subtasks', 'tags', 'task_tags', 'categories', 'events', 'event_exceptions',
  'reminders', 'habits', 'habit_entries', 'subjects', 'assessments', 'goals', 'goal_links',
  'notes', 'note_links', 'saved_filters', 'focus_sessions', 'activity_log',
] as const;

/** Campos de texto que não podem ser descartados em silêncio quando duas edições colidem. */
export const CONFLICT_TEXT_FIELDS: Record<string, string[]> = { notes: ['title', 'body'] };

const REQUIRED_COLUMNS = ['id', 'user_id', 'created_at', 'updated_at', 'deleted_at', 'device_id', 'server_seq'];

export interface Column {
  name: string;
  type: 'TEXT' | 'INTEGER' | 'REAL';
  notNull: boolean;
}
export interface TableMeta {
  name: string;
  columns: Column[];
  /** Colunas que o cliente envia e recebe (todas, menos server_seq, que é do servidor). */
  recordColumns: string[];
}
export type Registry = Map<string, TableMeta>;

/** Lê as colunas direto do banco: o SQL das migrations é a única fonte de verdade. */
export function loadRegistry(db: SqlDb): Registry {
  const registry: Registry = new Map();
  for (const name of SYNC_TABLES) {
    const rows = db.prepare(`PRAGMA table_info("${name}")`).all() as { name: string; type: string; notnull: number }[];
    if (rows.length === 0) throw new Error(`Tabela ausente no banco: ${name}`);
    const columns = rows.map((r) => ({
      name: r.name,
      type: r.type.toUpperCase() as Column['type'],
      notNull: r.notnull === 1,
    }));
    for (const required of REQUIRED_COLUMNS) {
      if (!columns.some((c) => c.name === required)) {
        throw new Error(`A tabela ${name} não tem a coluna de sincronização ${required}.`);
      }
    }
    registry.set(name, {
      name,
      columns,
      recordColumns: columns.map((c) => c.name).filter((c) => c !== 'server_seq'),
    });
  }
  return registry;
}
