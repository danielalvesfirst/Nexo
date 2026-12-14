import { fileURLToPath } from 'node:url';
import { createUser } from '../src/auth.ts';
import { openDatabase } from '../src/db.ts';
import type { SqlDb } from '../src/db.ts';
import { runMigrations } from '../src/migrate.ts';
import type { ApplyContext, PushOp, Row } from '../src/sync/apply.ts';
import { loadRegistry } from '../src/sync/registry.ts';
import type { Registry } from '../src/sync/registry.ts';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));
export const DEV_A = '018f0000-0000-7000-8000-00000000000a';
export const DEV_B = '018f0000-0000-7000-8000-00000000000b';
export const NOW = '2026-11-28T12:00:00.000Z';

export interface TestEnv {
  db: SqlDb;
  registry: Registry;
  userId: string;
  ctx: ApplyContext;
}

/** Banco em memória com as migrations reais, um usuário e o "agora" fixo em NOW. */
export function setup(): TestEnv {
  const db = openDatabase(':memory:');
  runMigrations(db, MIGRATIONS_DIR);
  const registry = loadRegistry(db);
  const userId = createUser(db, { email: 'daniel@exemplo.com', passwordHash: 'hash', now: NOW });
  return { db, registry, userId, ctx: { userId, now: () => NOW } };
}

let counter = 0;
export const uid = (): string => `018f0000-0000-7000-8000-${String(++counter).padStart(12, '0')}`;

/** Instante de teste: 09:00Z de 2026-11-28 mais `min` minutos (sempre antes de NOW). */
export const at = (min: number): string => new Date(Date.UTC(2026, 10, 28, 9, 0) + min * 60_000).toISOString();

const withSync = (fields: Row): Row => ({
  created_at: at(0),
  updated_at: at(0),
  deleted_at: null,
  device_id: DEV_A,
  ...fields,
});

export const task = (over: Row = {}): Row =>
  withSync({
    id: uid(), title: 'Tarefa', description: null, status: 'inbox', priority: 0, due_date: null,
    planned_start: null, estimated_minutes: null, project_id: null, position: 0, recurrence_rule: null,
    completed_at: null, ...over,
  });
export const note = (over: Row = {}): Row =>
  withSync({ id: uid(), title: 'Nota', body: '', conflict_of: null, ...over });
export const tag = (over: Row = {}): Row => withSync({ id: uid(), name: 'etiqueta', color: null, ...over });
export const habit = (over: Row = {}): Row =>
  withSync({
    id: uid(), name: 'Hábito', type: 'simple', target_value: null, unit: null, weekdays: 127,
    color: null, icon: null, start_date: null, archived_at: null, ...over,
  });

export const op = (table: string, record: Row, base: string | null = null): PushOp => ({
  op_id: uid(), table, base_updated_at: base, record,
});

export const getRow = (db: SqlDb, table: string, id: unknown): Row | undefined =>
  db.prepare(`SELECT * FROM "${table}" WHERE id = ?`).get(id) as Row | undefined;

export const count = (db: SqlDb, table: string): number =>
  Number((db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number }).n);
