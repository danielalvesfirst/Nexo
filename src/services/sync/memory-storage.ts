import type { TableName } from '../../types/tables.ts';
import type { Storage, Tx } from './storage.ts';
import type { HeldRecord, OutboxEntry, SyncRecord } from './types.ts';

const clone = <T>(v: T): T => structuredClone(v);

/** Storage em memória: usado nos testes (e como referência do comportamento esperado do Dexie). */
export function createMemoryStorage(): Storage {
  const records = new Map<string, SyncRecord>(); // "tabela:id"
  const outbox = new Map<number, OutboxEntry>();
  const bases = new Map<string, string>();
  const held = new Map<string, HeldRecord>();
  const meta = new Map<string, unknown>();
  let nextSeq = 1;

  const byStatus = (status: 'pending' | 'failed') =>
    [...outbox.values()].filter((e) => e.status === status).sort((a, b) => a.seq - b.seq);

  const tx: Tx = {
    getRecord: async (table, id) => {
      const r = records.get(`${table}:${id}`);
      return r ? clone(r) : undefined;
    },
    putRecord: async (table, record) => {
      records.set(`${table}:${record.id}`, clone(record));
    },
    allRecords: async (table: TableName) =>
      [...records.entries()].filter(([k]) => k.startsWith(`${table}:`)).map(([, v]) => clone(v)),

    addOutbox: async (entry) => {
      const seq = nextSeq++;
      outbox.set(seq, clone({ ...entry, seq }));
      return seq;
    },
    getOutbox: async (seq) => {
      const e = outbox.get(seq);
      return e ? clone(e) : undefined;
    },
    putOutbox: async (entry) => {
      outbox.set(entry.seq, clone(entry));
    },
    deleteOutbox: async (seq) => {
      outbox.delete(seq);
    },
    outboxByRecord: async (table, id) =>
      [...outbox.values()].filter((e) => e.table === table && e.record_id === id).map(clone),
    outboxByStatus: async (status, limit) => byStatus(status).slice(0, limit ?? Infinity).map(clone),
    countOutbox: async (status) => byStatus(status).length,

    getBase: async (key) => bases.get(key),
    setBase: async (key, updatedAt) => {
      bases.set(key, updatedAt);
    },
    getHeld: async (key) => {
      const h = held.get(key);
      return h ? clone(h) : undefined;
    },
    putHeld: async (h) => {
      held.set(h.key, clone(h));
    },
    deleteHeld: async (key) => {
      held.delete(key);
    },

    getMeta: async (key) => (meta.has(key) ? clone(meta.get(key)) : undefined),
    setMeta: async (key, value) => {
      meta.set(key, clone(value));
    },
  };

  // Uma transação por vez, como no IndexedDB para escrita.
  let chain: Promise<unknown> = Promise.resolve();
  return {
    run<T>(_mode: 'r' | 'rw', fn: (t: Tx) => Promise<T>): Promise<T> {
      const result = chain.then(() => fn(tx));
      chain = result.catch(() => undefined);
      return result;
    },
  };
}
