import { uuidV7 } from '../../lib/ids.ts';
import { compareVersions } from '../../lib/records.ts';
import { nowIso } from '../../lib/time.ts';
import { SYNC_TABLES, isTableName } from '../../types/tables.ts';
import type { TableName } from '../../types/tables.ts';
import type { Storage, Tx } from './storage.ts';
import type { OutboxEntry, Settle, SyncRecord } from './types.ts';
import type { ChangeWire } from './wire.ts';

/**
 * O banco local visto pelo app e pelo motor de sync. Toda escrita grava o registro E enfileira a
 * operação, na mesma transação. A lógica fica aqui, uma vez só; o que muda entre Dexie e memória
 * é o Storage por baixo.
 */
export interface SyncStore {
  write(items: { table: TableName; record: SyncRecord }[]): Promise<void>;
  get(table: TableName, id: string): Promise<SyncRecord | undefined>;
  all(table: TableName): Promise<SyncRecord[]>;

  pendingOps(limit: number): Promise<OutboxEntry[]>;
  /** Marca operações em voo: edições novas nesses registros viram uma operação nova, sem mexer nelas. */
  freeze(seqs: number[]): void;
  unfreeze(): void;
  settleOps(settles: Settle[]): Promise<void>;
  applyPulled(changes: ChangeWire[], cursor: number): Promise<{ held: number }>;
  stats(): Promise<{ pending: number; failed: number }>;
  failedOps(): Promise<OutboxEntry[]>;
  retryFailed(): Promise<void>;
  /** Servidor restaurado de um backup antigo: reenfileira tudo que existe neste aparelho. */
  requeueAll(): Promise<number>;

  getMeta<T = unknown>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
  setOnWrite(fn: (() => void) | undefined): void;
}

export interface SyncStoreOptions {
  newOpId?: () => string;
  now?: () => string;
}

const keyOf = (table: TableName, id: string) => `${table}:${id}`;

export function createSyncStore(storage: Storage, options: SyncStoreOptions = {}): SyncStore {
  const newOpId = options.newOpId ?? uuidV7;
  const now = options.now ?? nowIso;
  let frozen = new Set<number>();
  let onWrite: (() => void) | undefined;

  /** Grava o registro e enfileira. Se já há operação aberta (não em voo) para ele, funde nela. */
  async function enqueue(tx: Tx, table: TableName, record: SyncRecord, mode: 'edit' | 'requeue'): Promise<void> {
    if (mode === 'edit') await tx.putRecord(table, record);
    const open = (await tx.outboxByRecord(table, record.id)).filter((e) => !frozen.has(e.seq)).sort((a, b) => b.seq - a.seq)[0];
    if (open) {
      await tx.putOutbox({ ...open, record, status: 'pending', error: null, attempts: 0 });
      return;
    }
    await tx.addOutbox({
      op_id: newOpId(),
      table,
      record_id: record.id,
      base_updated_at: mode === 'requeue' ? null : ((await tx.getBase(keyOf(table, record.id))) ?? null),
      record,
      status: 'pending',
      error: null,
      attempts: 0,
      created_at: now(),
    });
  }

  /** Quando um registro deixa de ter edição pendente, decide entre a versão local e a que o servidor mandou. */
  async function reconcileHeld(tx: Tx, table: TableName, id: string): Promise<void> {
    if ((await tx.outboxByRecord(table, id)).length > 0) return; // ainda tem edição pendente
    const key = keyOf(table, id);
    const held = await tx.getHeld(key);
    if (!held) return;
    const local = await tx.getRecord(table, id);
    if (!local || compareVersions(held.record, local) > 0) {
      await tx.putRecord(table, held.record);
      await tx.setBase(key, held.record.updated_at);
    }
    await tx.deleteHeld(key);
  }

  return {
    async write(items) {
      await storage.run('rw', async (tx) => {
        for (const item of items) await enqueue(tx, item.table, item.record, 'edit');
      });
      onWrite?.();
    },
    get: (table, id) => storage.run('r', (tx) => tx.getRecord(table, id)),
    all: (table) => storage.run('r', (tx) => tx.allRecords(table)),

    async pendingOps(limit) {
      const rows = await storage.run('r', (tx) => tx.outboxByStatus('pending', limit + frozen.size));
      return rows.filter((e) => !frozen.has(e.seq)).slice(0, limit);
    },
    freeze(seqs) {
      frozen = new Set(seqs);
    },
    unfreeze() {
      frozen = new Set();
    },

    async settleOps(settles) {
      await storage.run('rw', async (tx) => {
        for (const s of settles) {
          const entry = await tx.getOutbox(s.seq);
          if (!entry) continue;
          if (s.outcome === 'failed') {
            await tx.putOutbox({ ...entry, status: 'failed', error: s.error, attempts: entry.attempts + 1 });
            continue;
          }
          await tx.deleteOutbox(entry.seq);
          if (s.outcome === 'applied' || s.outcome === 'duplicate') {
            await tx.setBase(keyOf(entry.table, entry.record_id), entry.record.updated_at);
          }
          await reconcileHeld(tx, entry.table, entry.record_id);
        }
      });
    },

    async applyPulled(changes, cursor) {
      const unknown = changes.find((c) => !isTableName(c.table));
      if (unknown) throw new Error(`O servidor enviou a tabela "${unknown.table}", que esta versão do app não conhece. Atualize o app.`);
      return storage.run('rw', async (tx) => {
        let held = 0;
        for (const change of changes) {
          const table = change.table as TableName;
          const key = keyOf(table, change.record.id);
          if ((await tx.outboxByRecord(table, change.record.id)).length > 0) {
            // edição local pendente: não pisa nela; guarda a versão do servidor para decidir depois
            const current = await tx.getHeld(key);
            if (!current || current.seq < change.seq) await tx.putHeld({ key, table, record: change.record, seq: change.seq });
            held += 1;
            continue;
          }
          await tx.putRecord(table, change.record);
          await tx.setBase(key, change.record.updated_at);
        }
        await tx.setMeta('cursor', cursor); // o cursor só anda junto com os registros aplicados
        return { held };
      });
    },

    async stats() {
      return storage.run('r', async (tx) => ({ pending: await tx.countOutbox('pending'), failed: await tx.countOutbox('failed') }));
    },
    failedOps: () => storage.run('r', (tx) => tx.outboxByStatus('failed')),
    async retryFailed() {
      await storage.run('rw', async (tx) => {
        for (const e of await tx.outboxByStatus('failed')) await tx.putOutbox({ ...e, status: 'pending', error: null, attempts: 0 });
      });
      onWrite?.();
    },

    async requeueAll() {
      let count = 0;
      await storage.run('rw', async (tx) => {
        for (const table of SYNC_TABLES) {
          for (const record of await tx.allRecords(table)) {
            await enqueue(tx, table, record, 'requeue');
            count += 1;
          }
        }
      });
      onWrite?.();
      return count;
    },

    getMeta: async <T = unknown>(key: string) => (await storage.run('r', (tx) => tx.getMeta(key))) as T | undefined,
    setMeta: (key, value) => storage.run('rw', (tx) => tx.setMeta(key, value)),
    setOnWrite(fn) {
      onWrite = fn;
    },
  };
}
