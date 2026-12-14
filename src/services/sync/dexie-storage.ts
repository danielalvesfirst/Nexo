import Dexie from 'dexie';
import type { Table } from 'dexie';
import type { TableName } from '../../types/tables.ts';
import type { Storage, Tx } from './storage.ts';

/** Tabelas de dados: a primeira coluna é a chave; as outras são índices (espelham os do servidor). */
const DATA_STORES: Record<TableName, string> = {
  projects: 'id, parent_id, updated_at',
  tasks: 'id, status, due_date, planned_start, project_id, updated_at, [status+position]',
  subtasks: 'id, task_id, updated_at',
  tags: 'id, updated_at',
  task_tags: 'id, task_id, tag_id, updated_at',
  categories: 'id, updated_at',
  events: 'id, starts_at, start_date, updated_at',
  event_exceptions: 'id, event_id, updated_at',
  reminders: 'id, [target_type+target_id], remind_at, updated_at',
  habits: 'id, updated_at',
  habit_entries: 'id, habit_id, entry_date, [habit_id+entry_date], updated_at',
  subjects: 'id, period, updated_at',
  assessments: 'id, subject_id, due_date, updated_at',
  goals: 'id, updated_at',
  goal_links: 'id, goal_id, [target_type+target_id], updated_at',
  notes: 'id, conflict_of, updated_at',
  note_links: 'id, note_id, [target_type+target_id], updated_at',
  saved_filters: 'id, updated_at',
  focus_sessions: 'id, task_id, started_at, updated_at',
  activity_log: 'id, [entity_type+entity_id], occurred_at, updated_at',
};

/** Tabelas só deste aparelho (nunca vão para o servidor). */
const LOCAL_STORES = {
  outbox: '++seq, [table+record_id], status, [status+seq]',
  bases: 'key',
  held: 'key',
  meta: 'key',
};

// O TypeScript 5.9 estoura ("instanciação profunda demais") ao checar `extends Dexie` com o Dexie 4.4; o tipo da base fica explícito.
const DexieBase = Dexie as unknown as new (name: string) => Dexie;

export class NexoDB extends DexieBase {
  constructor(name = 'nexo') {
    super(name);
    const schema = this.version(1) as unknown as { stores(definition: Record<string, string>): unknown };
    schema.stores({ ...DATA_STORES, ...LOCAL_STORES });
  }
}

export function createDexieStorage(db: NexoDB): Storage {
  const t = (name: string): Table => db.table(name);
  // Dentro da transação o que roda são promessas do Dexie (não funções `async` nativas, que fecham a transação antes da hora).
  // O tipo é só Promise para o TypeScript não estourar nos overloads do Dexie 4.4.
  const p = <T>(promise: unknown) => promise as Promise<T>;
  const tx: Tx = {
    getRecord: (table, id) => t(table).get(id),
    putRecord: (table, record) => p<void>(t(table).put(record).then(() => undefined)),
    allRecords: (table) => t(table).toArray(),

    addOutbox: (entry) => p<number>(t('outbox').add(entry).then((seq) => seq as number)),
    getOutbox: (seq) => t('outbox').get(seq),
    putOutbox: (entry) => p<void>(t('outbox').put(entry).then(() => undefined)),
    deleteOutbox: (seq) => t('outbox').delete(seq),
    outboxByRecord: (table, id) => t('outbox').where('[table+record_id]').equals([table, id]).toArray(),
    outboxByStatus: (status, limit) => {
      const query = t('outbox').where('[status+seq]').between([status, Dexie.minKey], [status, Dexie.maxKey]);
      return (limit ? query.limit(limit) : query).toArray();
    },
    countOutbox: (status) => t('outbox').where('status').equals(status).count(),

    getBase: (key) => p<string | undefined>(t('bases').get(key).then((row) => row?.updated_at)),
    setBase: (key, updatedAt) => p<void>(t('bases').put({ key, updated_at: updatedAt }).then(() => undefined)),
    getHeld: (key) => t('held').get(key),
    putHeld: (held) => p<void>(t('held').put(held).then(() => undefined)),
    deleteHeld: (key) => t('held').delete(key),

    getMeta: (key) => p<unknown>(t('meta').get(key).then((row) => row?.value)),
    setMeta: (key, value) => p<void>(t('meta').put({ key, value }).then(() => undefined)),
  };
  return {
    run: <T>(mode: 'r' | 'rw', fn: (tx: Tx) => Promise<T>) => {
      // assinatura simples de propósito: os overloads do Dexie 4.4 estouram o TypeScript ("instanciação profunda demais")
      const transaction = db.transaction.bind(db) as unknown as (m: 'r' | 'rw', tables: Table[], scope: () => Promise<T>) => Promise<T>;
      return transaction(mode === 'r' ? 'r' : 'rw', db.tables, () => fn(tx));
    },
  };
}
