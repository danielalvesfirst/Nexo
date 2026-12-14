import type { TableName } from '../../types/tables.ts';
import type { HeldRecord, OutboxEntry, SyncRecord } from './types.ts';

/** Operações primitivas dentro de uma transação. O Dexie e a memória (testes) implementam isto. */
export interface Tx {
  getRecord(table: TableName, id: string): Promise<SyncRecord | undefined>;
  putRecord(table: TableName, record: SyncRecord): Promise<void>;
  allRecords(table: TableName): Promise<SyncRecord[]>;

  addOutbox(entry: Omit<OutboxEntry, 'seq'>): Promise<number>;
  getOutbox(seq: number): Promise<OutboxEntry | undefined>;
  putOutbox(entry: OutboxEntry): Promise<void>;
  deleteOutbox(seq: number): Promise<void>;
  outboxByRecord(table: TableName, id: string): Promise<OutboxEntry[]>;
  /** Em ordem de seq. */
  outboxByStatus(status: 'pending' | 'failed', limit?: number): Promise<OutboxEntry[]>;
  countOutbox(status: 'pending' | 'failed'): Promise<number>;

  getBase(key: string): Promise<string | undefined>;
  setBase(key: string, updatedAt: string): Promise<void>;
  getHeld(key: string): Promise<HeldRecord | undefined>;
  putHeld(held: HeldRecord): Promise<void>;
  deleteHeld(key: string): Promise<void>;

  getMeta(key: string): Promise<unknown>;
  setMeta(key: string, value: unknown): Promise<void>;
}

export interface Storage {
  /** Tudo dentro de fn acontece numa transação (o Dexie desfaz tudo se fn lançar erro). */
  run<T>(mode: 'r' | 'rw', fn: (tx: Tx) => Promise<T>): Promise<T>;
}
