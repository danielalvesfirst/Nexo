import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

/** Interface mínima que o servidor usa do SQLite (o better-sqlite3 a satisfaz). */
export interface Stmt {
  run(...params: unknown[]): { changes: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}
export interface SqlDb {
  prepare(sql: string): Stmt;
  exec(sql: string): unknown;
  close(): void;
}

export function openDatabase(file: string): SqlDb {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  return db as unknown as SqlDb;
}

const cache = new WeakMap<SqlDb, Map<string, Stmt>>();

/** Prepara o statement uma vez só e reaproveita. */
export function stmt(db: SqlDb, sql: string): Stmt {
  let perDb = cache.get(db);
  if (!perDb) {
    perDb = new Map();
    cache.set(db, perDb);
  }
  let s = perDb.get(sql);
  if (!s) {
    s = db.prepare(sql);
    perDb.set(sql, s);
  }
  return s;
}

/** Transação que já pega o lock de escrita (o contador server_seq depende disso). Sem aninhar. */
export function transaction<T>(db: SqlDb, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* transação já encerrada */
    }
    throw err;
  }
}

/** Ponto de salvamento dentro de uma transação: se fn lançar, desfaz só o que fn fez. */
export function savepoint<T>(db: SqlDb, fn: () => T): T {
  db.exec('SAVEPOINT op');
  try {
    const result = fn();
    db.exec('RELEASE op');
    return result;
  } catch (err) {
    db.exec('ROLLBACK TO op');
    db.exec('RELEASE op');
    throw err;
  }
}
