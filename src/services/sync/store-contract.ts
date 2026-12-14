import { describe, expect, it } from 'vitest';
import { createRecord, updateRecord } from '../../lib/records.ts';
import type { RecordContext } from '../../lib/records.ts';
import { createSyncStore } from './store.ts';
import type { Storage } from './storage.ts';
import { at, taskFields } from './testing.ts';

/** O mesmo conjunto de testes roda contra o storage em memória e contra o Dexie (fake-indexeddb). */
export function describeStore(label: string, makeStorage: () => Storage): void {
  describe(`SyncStore · ${label}`, () => {
    let clock = at(0);
    let opCounter = 0;
    const ctxOf = (deviceId: string): RecordContext => ({
      userId: 'u1', deviceId, now: () => clock, newId: () => crypto.randomUUID(),
    });
    const a = ctxOf('dev-a');
    const b = ctxOf('dev-b');
    const fresh = () => {
      clock = at(0);
      return createSyncStore(makeStorage(), { newOpId: () => `op-${++opCounter}` });
    };

    it('funde edições seguidas do mesmo registro numa só operação', async () => {
      const store = fresh();
      const t = createRecord(a, taskFields('a'));
      await store.write([{ table: 'tasks', record: t }]);
      clock = at(5);
      const t2 = updateRecord(a, t, { title: 'b' });
      await store.write([{ table: 'tasks', record: t2 }]);
      clock = at(6);
      await store.write([{ table: 'tasks', record: updateRecord(a, t2, { title: 'c' }) }]);
      const ops = await store.pendingOps(10);
      expect(ops).toHaveLength(1);
      expect(ops[0].record.title).toBe('c');
      expect(ops[0].base_updated_at).toBeNull();
      expect((await store.get('tasks', t.id))?.title).toBe('c');
    });

    it('edição durante o envio vira operação nova e não mexe na que está em voo', async () => {
      const store = fresh();
      const t = createRecord(a, taskFields('a'));
      await store.write([{ table: 'tasks', record: t }]);
      const [first] = await store.pendingOps(10);
      store.freeze([first.seq]);
      clock = at(5);
      await store.write([{ table: 'tasks', record: updateRecord(a, t, { title: 'b' }) }]);
      expect(await store.pendingOps(10)).toHaveLength(1); // a em voo fica de fora
      expect((await store.stats()).pending).toBe(2);
      store.unfreeze();
      const ops = await store.pendingOps(10);
      expect(ops.map((o) => o.record.title)).toEqual(['a', 'b']);
      expect(ops[1].op_id).not.toBe(ops[0].op_id);
    });

    it('a base da edição é a versão do servidor que este aparelho já viu', async () => {
      const store = fresh();
      const fromServer = createRecord(b, taskFields('do servidor'));
      await store.applyPulled([{ table: 'tasks', seq: 1, record: fromServer }], 1);
      clock = at(5);
      await store.write([{ table: 'tasks', record: updateRecord(a, fromServer, { title: 'editado' }) }]);
      const [op] = await store.pendingOps(10);
      expect(op.base_updated_at).toBe(fromServer.updated_at);
    });

    it('applied apaga a operação e a próxima edição parte da versão enviada', async () => {
      const store = fresh();
      const t = createRecord(a, taskFields('a'));
      await store.write([{ table: 'tasks', record: t }]);
      const [op] = await store.pendingOps(10);
      await store.settleOps([{ seq: op.seq, outcome: 'applied' }]);
      expect(await store.stats()).toEqual({ pending: 0, failed: 0 });
      clock = at(5);
      await store.write([{ table: 'tasks', record: updateRecord(a, t, { title: 'b' }) }]);
      const [next] = await store.pendingOps(10);
      expect(next.base_updated_at).toBe(t.updated_at);
    });

    it('o pull sobrescreve o que não tem edição pendente e guarda o cursor', async () => {
      const store = fresh();
      const v1 = createRecord(b, taskFields('v1'));
      await store.applyPulled([{ table: 'tasks', seq: 1, record: v1 }], 1);
      clock = at(10);
      const v2 = updateRecord(b, v1, { title: 'v2' });
      const result = await store.applyPulled([{ table: 'tasks', seq: 2, record: v2 }], 2);
      expect(result.held).toBe(0);
      expect((await store.get('tasks', v1.id))?.title).toBe('v2');
      expect(await store.getMeta('cursor')).toBe(2);
    });

    it('o pull não pisa em registro com edição pendente; a confirmação decide quem vale', async () => {
      // (a) a edição local é mais nova que a do servidor: continua a local
      const s1 = fresh();
      const local = createRecord(a, taskFields('local-0'));
      await s1.write([{ table: 'tasks', record: local }]);
      clock = at(10);
      const server = { ...updateRecord(b, local, { title: 'servidor' }) };
      expect((await s1.applyPulled([{ table: 'tasks', seq: 3, record: server }], 3)).held).toBe(1);
      expect((await s1.get('tasks', local.id))?.title).toBe('local-0');
      expect(await s1.getMeta('cursor')).toBe(3);
      clock = at(20);
      await s1.write([{ table: 'tasks', record: updateRecord(a, local, { title: 'local-20' }) }]);
      const [op1] = await s1.pendingOps(10);
      await s1.settleOps([{ seq: op1.seq, outcome: 'applied' }]);
      expect((await s1.get('tasks', local.id))?.title).toBe('local-20');

      // (b) a edição local é mais antiga: o servidor venceu (stale) e a versão guardada é aplicada
      const s2 = fresh();
      await s2.write([{ table: 'tasks', record: local }]);
      await s2.applyPulled([{ table: 'tasks', seq: 3, record: server }], 3);
      const [op2] = await s2.pendingOps(10);
      await s2.settleOps([{ seq: op2.seq, outcome: 'stale' }]);
      expect((await s2.get('tasks', local.id))?.title).toBe('servidor');
    });

    it('recusada fica na fila com o erro; editar de novo ou tentar de novo recoloca para envio', async () => {
      const store = fresh();
      const t = createRecord(a, taskFields('a', { status: 'pendente' }));
      await store.write([{ table: 'tasks', record: t }]);
      const [op] = await store.pendingOps(10);
      await store.settleOps([{ seq: op.seq, outcome: 'failed', error: 'CHECK constraint failed' }]);
      expect(await store.stats()).toEqual({ pending: 0, failed: 1 });
      expect((await store.failedOps())[0].error).toBe('CHECK constraint failed');
      expect(await store.pendingOps(10)).toHaveLength(0);

      clock = at(5);
      await store.write([{ table: 'tasks', record: updateRecord(a, t, { status: 'todo' }) }]);
      expect(await store.stats()).toEqual({ pending: 1, failed: 0 });
      expect((await store.pendingOps(10))[0].op_id).toBe(op.op_id); // mesma operação, nada duplicado

      await store.settleOps([{ seq: op.seq, outcome: 'failed', error: 'de novo' }]);
      await store.retryFailed();
      expect(await store.stats()).toEqual({ pending: 1, failed: 0 });
    });

    it('requeueAll reenfileira tudo que existe, sem base', async () => {
      const store = fresh();
      const one = createRecord(a, taskFields('um'));
      const two = createRecord(a, taskFields('dois'));
      await store.write([{ table: 'tasks', record: one }, { table: 'tasks', record: two }]);
      await store.settleOps((await store.pendingOps(10)).map((o) => ({ seq: o.seq, outcome: 'applied' as const })));
      expect((await store.stats()).pending).toBe(0);
      expect(await store.requeueAll()).toBe(2);
      const ops = await store.pendingOps(10);
      expect(ops).toHaveLength(2);
      expect(ops.every((o) => o.base_updated_at === null)).toBe(true);
    });

    it('tabela desconhecida: lança erro e não anda o cursor', async () => {
      const store = fresh();
      const rec = createRecord(b, taskFields('x'));
      let error: unknown;
      try {
        await store.applyPulled([{ table: 'tasks', seq: 1, record: rec }, { table: 'futuro', seq: 2, record: rec }], 2);
      } catch (e) {
        error = e;
      }
      expect(String(error)).toMatch(/não conhece/);
      expect(await store.getMeta('cursor')).toBeUndefined();
      expect(await store.get('tasks', rec.id)).toBeUndefined();
    });
  });
}
