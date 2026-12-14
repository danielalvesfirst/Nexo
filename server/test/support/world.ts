import { createRecord, deleteRecord, updateRecord } from '../../../src/lib/records.ts';
import type { RecordContext } from '../../../src/lib/records.ts';
import { createSyncEngine } from '../../../src/services/sync/engine.ts';
import type { SyncEngine, SyncStatus } from '../../../src/services/sync/engine.ts';
import { createMemoryStorage } from '../../../src/services/sync/memory-storage.ts';
import { createSyncStore } from '../../../src/services/sync/store.ts';
import type { SyncStore } from '../../../src/services/sync/store.ts';
import type { SyncRecord } from '../../../src/services/sync/types.ts';
import { TransportError } from '../../../src/services/sync/wire.ts';
import type { PushOpWire, Transport } from '../../../src/services/sync/wire.ts';
import type { TableName } from '../../../src/types/tables.ts';
import { applyOps } from '../../src/sync/apply.ts';
import type { PushOp } from '../../src/sync/apply.ts';
import { pullChanges } from '../../src/sync/pull.ts';
import { setup } from '../helpers.ts';
import type { TestEnv } from '../helpers.ts';
import { at } from '../helpers.ts';

export interface Flags {
  offline: boolean;
  rejectAuth: boolean;
  dropNextResponse: boolean;
  beforePull?: () => Promise<void>;
  pushCalls: number;
  pullCalls: number;
}

export interface Device {
  name: string;
  store: SyncStore;
  engine: SyncEngine;
  flags: Flags;
  ctx: RecordContext;
  setClock(minutes: number): void;
  setToken(token: string | null): void;
  create(table: TableName, fields: Record<string, unknown>): Promise<SyncRecord>;
  edit(table: TableName, id: string, changes: Record<string, unknown>): Promise<SyncRecord>;
  remove(table: TableName, id: string): Promise<SyncRecord>;
  sync(): Promise<SyncStatus>;
  get(table: TableName, id: string): Promise<SyncRecord | undefined>;
  all(table: TableName): Promise<SyncRecord[]>;
}

const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T; // passa pela "rede": só o que cabe em JSON

/** Um servidor real (o código de server/src sobre SQLite) e aparelhos simulados falando com ele sem HTTP. */
export function makeWorld() {
  const server: { env: TestEnv } = { env: setup() };

  function transportFor(flags: Flags): Transport {
    return {
      async push(_token, ops: PushOpWire[]) {
        flags.pushCalls += 1;
        if (flags.offline) throw new TransportError('network', 'sem rede');
        if (flags.rejectAuth) throw new TransportError('auth', 'Sessão expirada.', 401);
        const { env } = server;
        const results = applyOps(env.db, env.registry, env.ctx, wire(ops) as unknown as PushOp[]);
        const response = { results, last_seq: lastSeqOf(env), server_time: env.ctx.now() };
        if (flags.dropNextResponse) {
          flags.dropNextResponse = false;
          throw new TransportError('network', 'resposta perdida'); // o servidor aplicou, o aparelho não soube
        }
        return wire(response);
      },
      async pull(_token, since, limit) {
        flags.pullCalls += 1;
        if (flags.offline) throw new TransportError('network', 'sem rede');
        if (flags.rejectAuth) throw new TransportError('auth', 'Sessão expirada.', 401);
        const { env } = server;
        const result = { ...pullChanges(env.db, env.registry, env.userId, since, limit), server_time: env.ctx.now() };
        const hook = flags.beforePull;
        if (hook) {
          flags.beforePull = undefined;
          await hook(); // o usuário edita enquanto a resposta está "a caminho"
        }
        return wire(result) as never;
      },
    };
  }

  function device(name: string, deviceId: string, options: { batchSize?: number; pageSize?: number } = {}): Device {
    let clock = at(0);
    let token: string | null = 'token-de-teste';
    const flags: Flags = { offline: false, rejectAuth: false, dropNextResponse: false, pushCalls: 0, pullCalls: 0 };
    const store = createSyncStore(createMemoryStorage());
    const engine = createSyncEngine({
      store,
      transport: transportFor(flags),
      getToken: async () => token,
      now: () => clock,
      ...options,
    });
    const ctx: RecordContext = { userId: server.env.userId, deviceId, now: () => clock, newId: () => crypto.randomUUID() };
    const need = async (table: TableName, id: string) => {
      const rec = await store.get(table, id);
      if (!rec) throw new Error(`${name}: ${table}/${id} não existe neste aparelho`);
      return rec;
    };
    return {
      name, store, engine, flags, ctx,
      setClock: (minutes) => { clock = at(minutes); },
      setToken: (t) => { token = t; },
      async create(table, fields) {
        const record = createRecord(ctx, fields);
        await store.write([{ table, record }]);
        return record;
      },
      async edit(table, id, changes) {
        const record = updateRecord(ctx, await need(table, id), changes);
        await store.write([{ table, record }]);
        return record;
      },
      async remove(table, id) {
        const record = deleteRecord(ctx, await need(table, id));
        await store.write([{ table, record }]);
        return record;
      },
      sync: () => engine.syncOnce(),
      get: (table, id) => store.get(table, id),
      all: (table) => store.all(table),
    };
  }

  return { server, device };
}

function lastSeqOf(env: TestEnv): number {
  const row = env.db.prepare('SELECT last_seq FROM sync_state WHERE user_id = ?').get(env.userId) as { last_seq: number };
  return Number(row.last_seq);
}
