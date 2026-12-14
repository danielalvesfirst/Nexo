import { describe, expect, it } from 'vitest';
import { noteFields, taskFields } from '../../src/services/sync/testing.ts';
import { applyOps } from '../src/sync/apply.ts';
import { at, count, op, setup } from './helpers.ts';
import { makeWorld } from './support/world.ts';

const DEV_A = '018f0000-0000-7000-8000-00000000000a';
const DEV_B = '018f0000-0000-7000-8000-00000000000b';

// Dois aparelhos simulados + o servidor de verdade (server/src) sobre SQLite, sem HTTP.
describe('sincronização de ponta a ponta', () => {
  it('o que um aparelho cria offline aparece no outro depois de sincronizar', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    const b = device('B', DEV_B);
    a.flags.offline = true;
    const t1 = await a.create('tasks', taskFields('comprar café'));
    await a.create('tasks', taskFields('ligar para o banco'));
    await a.create('tasks', taskFields('estudar'));
    const offline = await a.sync();
    expect(offline.state).toBe('offline');
    expect(offline.pending).toBe(3);

    a.flags.offline = false;
    const online = await a.sync();
    expect(online.state).toBe('synced');
    expect(online.pending).toBe(0);

    expect((await b.sync()).state).toBe('synced');
    expect(await b.all('tasks')).toHaveLength(3);
    expect((await b.get('tasks', t1.id))?.title).toBe('comprar café');
  });

  it('a edição feita offline que só chega depois ainda é entregue (cursor do servidor)', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    const b = device('B', DEV_B);
    const t = await a.create('tasks', taskFields('original'));
    await a.sync();
    await b.sync();

    b.setClock(60); // 10:00
    const u = await b.create('tasks', taskFields('do B'));
    await b.sync();

    a.setClock(30); // 09:30: editado offline, ANTES do que o B já viu
    await a.edit('tasks', t.id, { title: 'editado offline' });
    await a.sync();
    await b.sync();

    expect((await b.get('tasks', t.id))?.title).toBe('editado offline');
    expect(((await a.get('tasks', t.id))?.updated_at as string) < (u.updated_at as string)).toBe(true);
  });

  it('edição simultânea da mesma tarefa: vale a mais recente e os dois convergem', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    const b = device('B', DEV_B);
    const t = await a.create('tasks', taskFields('base'));
    await a.sync();
    await b.sync();

    a.setClock(60);
    await a.edit('tasks', t.id, { title: 'do A' });
    b.setClock(65);
    await b.edit('tasks', t.id, { title: 'do B' }); // 5 min depois: vence

    await a.sync();
    await b.sync();
    await a.sync();
    expect((await a.get('tasks', t.id))?.title).toBe('do B');
    expect((await b.get('tasks', t.id))?.title).toBe('do B');
  });

  it('se a edição que chega primeiro é a mais nova, a outra perde e o aparelho aprende o vencedor', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    const b = device('B', DEV_B);
    const t = await a.create('tasks', taskFields('base'));
    await a.sync();
    await b.sync();

    a.setClock(70);
    await a.edit('tasks', t.id, { title: 'do A (mais nova)' });
    b.setClock(60);
    await b.edit('tasks', t.id, { title: 'do B (mais antiga)' });
    await a.sync();
    await b.sync(); // o servidor recusa a do B como stale e o pull traz a do A

    expect((await b.get('tasks', t.id))?.title).toBe('do A (mais nova)');
    expect((await b.engine.getStatus()).state).toBe('synced');
  });

  it('pull durante uma edição pendente não a atropela (a mais nova do usuário vence)', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    const b = device('B', DEV_B);
    const t = await a.create('tasks', taskFields('base'));
    await a.sync();
    await b.sync();
    a.setClock(70);
    await a.edit('tasks', t.id, { title: 'A1' });
    await a.sync();

    b.flags.beforePull = async () => {
      b.setClock(80);
      await b.edit('tasks', t.id, { title: 'B-no-meio' }); // o usuário edita durante o ciclo
    };
    expect((await b.sync()).state).toBe('pending'); // a versão do A ficou guardada, a edição do B intacta
    expect((await b.get('tasks', t.id))?.title).toBe('B-no-meio');
    expect((await b.sync()).state).toBe('synced');
    await a.sync();
    expect((await a.get('tasks', t.id))?.title).toBe('B-no-meio');
    expect((await b.get('tasks', t.id))?.title).toBe('B-no-meio');
  });

  it('pull durante uma edição pendente MAIS ANTIGA: o servidor vence e o aparelho aprende sem outro pull', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    const b = device('B', DEV_B);
    const t = await a.create('tasks', taskFields('base'));
    await a.sync();
    await b.sync();
    a.setClock(70);
    await a.edit('tasks', t.id, { title: 'A1' });
    await a.sync();

    b.flags.beforePull = async () => {
      b.setClock(60);
      await b.edit('tasks', t.id, { title: 'B-antiga' });
    };
    await b.sync();
    await b.sync();
    expect((await b.get('tasks', t.id))?.title).toBe('A1');
  });

  it('notas editadas ao mesmo tempo: nenhuma versão se perde (a que perde vira cópia)', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    const b = device('B', DEV_B);
    const n = await a.create('notes', noteFields('Ideias', 'base'));
    await a.sync();
    await b.sync();

    a.setClock(70);
    await a.edit('notes', n.id, { body: 'texto do A' });
    b.setClock(75);
    await b.edit('notes', n.id, { body: 'texto do B' });
    await a.sync();
    await b.sync();
    await a.sync();

    for (const d of [a, b]) {
      const notes = await d.all('notes');
      expect(notes).toHaveLength(2);
      expect(notes.map((x) => x.body).sort()).toEqual(['texto do A', 'texto do B']);
      const copy = notes.find((x) => x.conflict_of !== null);
      expect(copy?.conflict_of).toBe(n.id);
      expect(copy?.title).toMatch(/cópia de conflito/);
      expect((await d.get('notes', n.id))?.body).toBe('texto do B');
    }
  });

  it('notas editadas em sequência (um aparelho já tinha a versão do outro) não geram cópia', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    const b = device('B', DEV_B);
    const n = await a.create('notes', noteFields('Ideias', 'base'));
    await a.sync();
    await b.sync();
    a.setClock(70);
    await a.edit('notes', n.id, { body: 'x1' });
    await a.sync();
    await b.sync(); // o B recebe x1 antes de editar
    b.setClock(80);
    await b.edit('notes', n.id, { body: 'x2' });
    await b.sync();
    await a.sync();
    expect(await a.all('notes')).toHaveLength(1);
    expect((await a.get('notes', n.id))?.body).toBe('x2');
  });

  it('operação recusada fica na fila com o erro, não trava as outras, e segue depois de corrigida', async () => {
    const { device, server } = makeWorld();
    const a = device('A', DEV_A);
    const boa = await a.create('tasks', taskFields('boa'));
    const ruim = await a.create('tasks', taskFields('ruim', { status: 'pendente' }));
    const status = await a.sync();
    expect(status.state).toBe('error');
    expect(status.failed).toBe(1);
    expect(status.pending).toBe(0);
    expect(count(server.env.db, 'tasks')).toBe(1);
    expect((await a.store.failedOps())[0].error).toMatch(/CHECK/);
    expect(boa.id).not.toBe(ruim.id);

    a.setClock(5);
    await a.edit('tasks', ruim.id, { status: 'todo' });
    expect((await a.sync()).state).toBe('synced');
    expect(count(server.env.db, 'tasks')).toBe(2);
  });

  it('resposta perdida: o reenvio é reconhecido e nada é aplicado duas vezes', async () => {
    const { device, server } = makeWorld();
    const a = device('A', DEV_A);
    await a.create('tasks', taskFields('única'));
    a.flags.dropNextResponse = true;
    const first = await a.sync();
    expect(first.state).toBe('offline');
    expect(first.pending).toBe(1);
    expect(count(server.env.db, 'tasks')).toBe(1); // o servidor aplicou

    const second = await a.sync();
    expect(second.state).toBe('synced');
    expect(second.pending).toBe(0);
    expect(count(server.env.db, 'tasks')).toBe(1);
    expect(count(server.env.db, 'applied_ops')).toBe(1);
  });

  it('servidor restaurado de um backup antigo: o aparelho reenvia o que ele perdeu', async () => {
    const { device, server } = makeWorld();
    const a = device('A', DEV_A);
    const t1 = await a.create('tasks', taskFields('t1'));
    await a.sync();
    await a.create('tasks', taskFields('t2'));
    await a.sync();
    expect(await a.store.getMeta('cursor')).toBe(2);

    // o servidor "volta no tempo": só conhece a t1
    const restored = setup();
    applyOps(restored.db, restored.registry, restored.ctx, [op('tasks', { ...t1 })]);
    server.env = restored;

    expect((await a.sync()).state).toBe('synced');
    expect(count(restored.db, 'tasks')).toBe(2);
    expect(await a.all('tasks')).toHaveLength(2);
  });

  it('exclusão lógica se propaga e o registro continua existindo', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    const b = device('B', DEV_B);
    const t = await a.create('tasks', taskFields('apagar'));
    await a.sync();
    await b.sync();
    a.setClock(10);
    await a.remove('tasks', t.id);
    await a.sync();
    await b.sync();
    expect((await b.get('tasks', t.id))?.deleted_at).toBe(at(10));
  });

  it('lotes e páginas pequenos percorrem tudo, sem perder nem repetir', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A, { batchSize: 2, pageSize: 2 });
    const b = device('B', DEV_B, { batchSize: 2, pageSize: 2 });
    for (let i = 1; i <= 5; i++) await a.create('tasks', taskFields(`tarefa ${i}`));
    await a.sync();
    expect(a.flags.pushCalls).toBe(3); // 2 + 2 + 1
    await b.sync();
    expect(b.flags.pullCalls).toBe(3);
    expect((await b.all('tasks')).map((t) => t.title).sort()).toEqual(['tarefa 1', 'tarefa 2', 'tarefa 3', 'tarefa 4', 'tarefa 5']);
  });

  it('sessão expirada: os dados e a fila continuam intactos', async () => {
    const { device } = makeWorld();
    const a = device('A', DEV_A);
    await a.create('tasks', taskFields('não pode se perder'));
    a.flags.rejectAuth = true;
    const status = await a.sync();
    expect(status.state).toBe('auth');
    expect(status.pending).toBe(1);
    expect(await a.all('tasks')).toHaveLength(1);

    a.flags.rejectAuth = false;
    expect((await a.sync()).state).toBe('synced');
  });
});
