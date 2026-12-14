import { describe, expect, it } from 'vitest';
import { createRecord } from '../../lib/records.ts';
import type { RecordContext } from '../../lib/records.ts';
import { createSyncEngine } from './engine.ts';
import type { SyncState } from './engine.ts';
import { createMemoryStorage } from './memory-storage.ts';
import { createSyncStore } from './store.ts';
import { at, taskFields } from './testing.ts';
import { TransportError } from './wire.ts';
import type { PullResponse, PushResponse, Transport } from './wire.ts';

const ctx: RecordContext = { userId: 'u1', deviceId: 'dev-a', now: () => at(0), newId: () => crypto.randomUUID() };
const emptyPull: PullResponse = { changes: [], next_cursor: 0, has_more: false, last_seq: 0, server_time: at(0) };

function stub(over: Partial<Transport> = {}) {
  const calls = { push: 0, pull: 0 };
  const transport: Transport = {
    push: async (_t, ops) => {
      calls.push += 1;
      const res: PushResponse = { results: ops.map((o) => ({ op_id: o.op_id, status: 'applied' as const })), last_seq: 0, server_time: at(0) };
      return res;
    },
    pull: async () => {
      calls.pull += 1;
      return emptyPull;
    },
    ...over,
  };
  return { transport, calls };
}

function setup(over: Partial<Transport> = {}, token: string | null = 'token') {
  const store = createSyncStore(createMemoryStorage());
  const { transport, calls } = stub(over);
  const engine = createSyncEngine({ store, transport, getToken: async () => token, now: () => at(0) });
  return { store, engine, calls };
}
const oneTask = (store: ReturnType<typeof setup>['store']) =>
  store.write([{ table: 'tasks', record: createRecord(ctx, taskFields('t')) }]);

describe('motor de sincronização', () => {
  it('sem sessão, fica em "auth" e não toca na rede nem na fila', async () => {
    const { store, engine, calls } = setup({}, null);
    await oneTask(store);
    const status = await engine.syncOnce();
    expect(status.state).toBe('auth');
    expect(status.pending).toBe(1);
    expect(calls.push + calls.pull).toBe(0);
  });

  it('um ciclo completo envia a fila e termina "synced"', async () => {
    const { store, engine, calls } = setup();
    await oneTask(store);
    const status = await engine.syncOnce();
    expect(status.state).toBe('synced');
    expect(status.pending).toBe(0);
    expect(status.lastSyncAt).toBe(at(0));
    expect(calls.push).toBe(1);
    expect(calls.pull).toBe(1);
  });

  it('sem rede, fica "offline" e mantém tudo na fila', async () => {
    const { store, engine } = setup({ push: async () => { throw new TransportError('network', 'sem rede'); } });
    await oneTask(store);
    const status = await engine.syncOnce();
    expect(status.state).toBe('offline');
    expect(status.pending).toBe(1);
    expect(status.lastError).toBeNull();
  });

  it('sessão expirada no servidor vira "auth"', async () => {
    const { engine } = setup({ pull: async () => { throw new TransportError('auth', 'Sessão expirada.', 401); } });
    const status = await engine.syncOnce();
    expect(status.state).toBe('auth');
    expect(status.lastError).toBe('Sessão expirada.');
  });

  it('operação recusada vira "error" com a contagem, sem perder as outras', async () => {
    const { store, engine } = setup({
      push: async (_t, ops) => ({
        results: ops.map((o, i) => (i === 0 ? { op_id: o.op_id, status: 'rejected' as const, error: 'inválida' } : { op_id: o.op_id, status: 'applied' as const })),
        last_seq: 0, server_time: at(0),
      }),
    });
    await store.write([
      { table: 'tasks', record: createRecord(ctx, taskFields('ruim')) },
      { table: 'tasks', record: createRecord(ctx, taskFields('boa')) },
    ]);
    const status = await engine.syncOnce();
    expect(status.state).toBe('error');
    expect(status.failed).toBe(1);
    expect(status.pending).toBe(0);
  });

  it('tabela desconhecida no pull: erro explícito e cursor parado', async () => {
    const rec = createRecord(ctx, taskFields('x'));
    const { store, engine } = setup({
      pull: async () => ({ ...emptyPull, changes: [{ table: 'futuro', seq: 1, record: rec }], next_cursor: 1 }),
    });
    const status = await engine.syncOnce();
    expect(status.state).toBe('error');
    expect(status.lastError).toMatch(/não conhece/);
    expect(await store.getMeta('cursor')).toBeUndefined();
  });

  it('resposta do servidor sem resultados não vira laço infinito', async () => {
    const { store, engine } = setup({ push: async () => ({ results: [], last_seq: 0, server_time: at(0) }) });
    await oneTask(store);
    const status = await engine.syncOnce();
    expect(status.state).toBe('error');
    expect(status.pending).toBe(1);
  });

  it('chamadas simultâneas se fundem e rodam um ciclo extra para o que mudou no meio', async () => {
    const { engine, calls } = setup();
    const [a, b] = await Promise.all([engine.syncOnce(), engine.syncOnce()]);
    expect(a).toBe(b);
    expect(calls.pull).toBe(2);
  });

  it('avisa quem assina a cada mudança de estado', async () => {
    const { engine } = setup();
    const seen: SyncState[] = [];
    const off = engine.subscribe(() => seen.push(engine.getStatus().state));
    await engine.syncOnce();
    off();
    expect(seen[0]).toBe('syncing');
    expect(seen[seen.length - 1]).toBe('synced');
  });
});
