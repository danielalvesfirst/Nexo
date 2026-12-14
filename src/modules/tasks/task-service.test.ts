import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../lib/errors.ts';
import { taskTagId } from '../../lib/ids.ts';
import type { RecordContext } from '../../lib/records.ts';
import { createMemoryStorage } from '../../services/sync/memory-storage.ts';
import { createSyncStore } from '../../services/sync/store.ts';
import { at } from '../../services/sync/testing.ts';
import type { ProjectRecord, SavedFilterRecord, SubtaskRecord, TagRecord, TaskRecord, TaskTagRecord } from '../../types/records.ts';
import { buildTasksData, EMPTY_FILTER, parseSavedFilter } from './domain.ts';
import { createTasksService } from './task-service.ts';

function setup() {
  let clock = 0;
  let n = 0;
  const store = createSyncStore(createMemoryStorage());
  const ctx: RecordContext = { userId: 'u1', deviceId: 'dev-a', now: () => at(clock), newId: () => `id-${String(++n).padStart(4, '0')}` };
  const svc = createTasksService({ store, context: async () => ctx });
  const tick = (minutes = 1) => { clock += minutes; };
  const tasks = async () => ((await store.all('tasks')) as TaskRecord[]).filter((t) => !t.deleted_at);
  const failure = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return e instanceof ValidationError ? e.message : `OUTRO ERRO: ${String(e)}`;
    }
    return 'não falhou';
  };
  return { store, svc, tick, tasks, failure };
}

describe('criar e editar tarefas', () => {
  it('cria com padrões, vai para o fim da coluna e enfileira para sincronizar', async () => {
    const { svc, store } = setup();
    const a = await svc.createTask({ title: '  Comprar   café  ' });
    const b = await svc.createTask({ title: 'Segunda', priority: 3, due_date: '2026-12-01' });
    expect(a).toMatchObject({ title: 'Comprar café', status: 'todo', priority: 0, project_id: null, completed_at: null });
    expect(b.position).toBeGreaterThan(a.position);
    expect((await store.stats()).pending).toBe(2);
  });

  it('recusa entradas inválidas com mensagem em português', async () => {
    const { svc, failure, store } = setup();
    expect(await failure(svc.createTask({ title: '   ' }))).toBe('Dê um título à tarefa.');
    expect(await failure(svc.createTask({ title: 'x'.repeat(501) }))).toMatch(/500/);
    expect(await failure(svc.createTask({ title: 'a', due_date: '2026-02-30' }))).toBe('Prazo inválido.');
    expect(await failure(svc.createTask({ title: 'a', priority: 7 }))).toBe('Prioridade inválida.');
    expect(await failure(svc.createTask({ title: 'a', estimated_minutes: 0 }))).toMatch(/1 e 1440/);
    expect(await failure(svc.createTask({ title: 'a', planned_start: '2026-11-28 09:00' }))).toMatch(/Horário/);
    expect(await failure(svc.createTask({ title: 'a', project_id: 'nao-existe' }))).toMatch(/projeto/);
    expect((await store.stats()).pending).toBe(0); // nada foi gravado
  });

  it('concluir marca a data e reabrir limpa; mudar de status manda para o fim da nova coluna', async () => {
    const { svc, tick } = setup();
    const a = await svc.createTask({ title: 'a' });
    await svc.createTask({ title: 'b' });
    tick(5);
    const done = await svc.updateTask(a.id, { status: 'done' });
    expect(done.completed_at).toBe(at(5));
    tick(5);
    const reopened = await svc.updateTask(a.id, { status: 'todo' });
    expect(reopened.completed_at).toBeNull();
    expect(reopened.position).toBeGreaterThan(a.position); // foi para o fim da coluna "a fazer"
    const same = await svc.updateTask(a.id, { title: 'a' });
    expect(same.updated_at).toBe(reopened.updated_at); // nada mudou: nada é gravado
  });

  it('valida a edição e recusa tarefa removida', async () => {
    const { svc, failure } = setup();
    const a = await svc.createTask({ title: 'a' });
    expect(await failure(svc.updateTask(a.id, { due_date: 'amanhã' }))).toBe('Prazo inválido.');
    await svc.removeTask(a.id);
    expect(await failure(svc.updateTask(a.id, { title: 'b' }))).toBe('Essa tarefa não existe mais.');
    await svc.restoreTask(a.id);
    expect((await svc.updateTask(a.id, { title: 'b' })).title).toBe('b');
  });

  it('caixa de entrada vira tarefa; quem não está na caixa é recusado', async () => {
    const { svc, failure } = setup();
    const idea = await svc.createTask({ title: 'ideia', status: 'inbox' });
    const task = await svc.convertInboxItem(idea.id, { priority: 2, due_date: '2026-12-02' });
    expect(task).toMatchObject({ status: 'todo', priority: 2, due_date: '2026-12-02' });
    expect(await failure(svc.convertInboxItem(idea.id))).toMatch(/já não está/);
  });
});

describe('Kanban', () => {
  const titlesIn = async (tasks: () => Promise<TaskRecord[]>, status: string) =>
    (await tasks()).filter((t) => t.status === status).sort((a, b) => a.position - b.position).map((t) => t.title);

  it('move entre colunas, entre vizinhos e para o fim', async () => {
    const { svc, tasks, tick } = setup();
    const [a, b, c] = [await svc.createTask({ title: 'A' }), await svc.createTask({ title: 'B' }), await svc.createTask({ title: 'C' })];
    tick();
    await svc.moveTask(c.id, 'todo', a.id); // C antes de A
    expect(await titlesIn(tasks, 'todo')).toEqual(['C', 'A', 'B']);
    await svc.moveTask(c.id, 'todo', null); // C para o fim
    expect(await titlesIn(tasks, 'todo')).toEqual(['A', 'B', 'C']);
    tick();
    const moved = await svc.moveTask(a.id, 'in_progress', null); // outra coluna vazia
    expect(moved.status).toBe('in_progress');
    await svc.moveTask(b.id, 'in_progress', a.id); // B antes de A, na outra coluna
    expect(await titlesIn(tasks, 'in_progress')).toEqual(['B', 'A']);
    expect(await titlesIn(tasks, 'todo')).toEqual(['C']);
    tick();
    const done = await svc.moveTask(a.id, 'done', null);
    expect(done.completed_at).toBe(at(3));
    expect((await svc.moveTask(a.id, 'done', a.id)).id).toBe(a.id); // soltar em cima de si mesma não faz nada
  });

  it('reespaça a coluna quando as posições ficam apertadas demais', async () => {
    const { svc, tasks, store, tick } = setup();
    const [a, b, c] = [await svc.createTask({ title: 'A' }), await svc.createTask({ title: 'B' }), await svc.createTask({ title: 'C' })];
    tick();
    // força duas posições praticamente iguais entre A e B
    const rawB = (await store.get('tasks', b.id)) as TaskRecord;
    await store.write([{ table: 'tasks', record: { ...rawB, position: a.position + 1e-9, updated_at: at(50) } }]);
    await svc.moveTask(c.id, 'todo', b.id); // C entre A e B
    const col = (await tasks()).sort((x, y) => x.position - y.position);
    expect(col.map((t) => t.title)).toEqual(['A', 'C', 'B']);
    expect(col.map((t) => t.position)).toEqual([1024, 2048, 3072]);
  });
});

describe('etiquetas e subtarefas', () => {
  it('não duplica etiqueta por maiúscula ou acento e reaproveita o vínculo ao marcar de novo', async () => {
    const { svc, store, tick } = setup();
    const t = await svc.createTask({ title: 'a' });
    const t1 = await svc.addTag(t.id, '  Café ');
    const t2 = await svc.addTag(t.id, '#cafe');
    expect(t2.id).toBe(t1.id);
    expect(((await store.all('tags')) as TagRecord[]).length).toBe(1);
    expect(((await store.all('task_tags')) as TaskTagRecord[]).length).toBe(1);
    tick();
    await svc.removeTag(t.id, t1.id);
    tick();
    await svc.addTag(t.id, 'café');
    const links = (await store.all('task_tags')) as TaskTagRecord[];
    expect(links).toHaveLength(1); // o mesmo registro, de volta
    expect(links[0].id).toBe(taskTagId(t.id, t1.id));
    expect(links[0].deleted_at).toBeNull();
  });

  it('cria a tarefa já com etiquetas num único lote', async () => {
    const { svc, store } = setup();
    const tag = await svc.findOrCreateTag('estudo');
    const before = (await store.stats()).pending;
    const t = await svc.createTask({ title: 'prova', tagIds: [tag.id, tag.id] });
    expect((await store.stats()).pending).toBe(before + 2); // a tarefa + um vínculo (sem duplicar)
    expect(((await store.all('task_tags')) as TaskTagRecord[]).map((l) => l.task_id)).toEqual([t.id]);
  });

  it('subtarefas: adicionar, marcar, renomear, remover', async () => {
    const { svc, store, tick } = setup();
    const t = await svc.createTask({ title: 'a' });
    const s1 = await svc.addSubtask(t.id, 'primeira');
    const s2 = await svc.addSubtask(t.id, 'segunda');
    expect(s2.position).toBeGreaterThan(s1.position);
    tick();
    await svc.setSubtaskDone(s1.id, true);
    const stamp = ((await store.get('subtasks', s1.id)) as SubtaskRecord).updated_at;
    tick();
    await svc.setSubtaskDone(s1.id, true); // já estava marcada: não é uma edição
    expect(((await store.get('subtasks', s1.id)) as SubtaskRecord).updated_at).toBe(stamp);
    await svc.renameSubtask(s2.id, '  segunda   ajustada ');
    await svc.removeSubtask(s2.id);
    const rows = (await store.all('subtasks')) as SubtaskRecord[];
    expect(rows.find((s) => s.id === s1.id)?.done).toBe(1);
    expect(rows.find((s) => s.id === s2.id)?.title).toBe('segunda ajustada');
    expect(rows.find((s) => s.id === s2.id)?.deleted_at).not.toBeNull();
    const data = buildTasksData({
      tasks: [t], taskTags: [], subtasks: rows, projects: [], tags: [], savedFilters: [],
    });
    expect(data.items[0].subtasks).toEqual({ done: 1, total: 1 });
  });
});

describe('projetos', () => {
  it('cria, edita e valida', async () => {
    const { svc, failure } = setup();
    const p = await svc.createProject({ name: ' Faculdade ', color: '#2f6fed', icon: 'GraduationCap', start_date: '2026-08-01', end_date: '2026-12-15' });
    expect(p.name).toBe('Faculdade');
    expect(await failure(svc.createProject({ name: '' }))).toMatch(/nome/);
    expect(await failure(svc.createProject({ name: 'x', color: 'azul' }))).toBe('Cor inválida.');
    expect(await failure(svc.createProject({ name: 'x', start_date: '2026-12-01', end_date: '2026-11-01' }))).toMatch(/antes do início/);
    expect(await failure(svc.updateProject(p.id, { end_date: '2026-07-01' }))).toMatch(/antes do início/);
    const renamed = await svc.updateProject(p.id, { name: 'Faculdade 2026.2' });
    expect(renamed.name).toBe('Faculdade 2026.2');
    expect((await svc.updateProject(p.id, { name: 'Faculdade 2026.2', color: '#2f6fed' })).updated_at).toBe(renamed.updated_at); // nada mudou
  });

  it('subprojetos não formam ciclo', async () => {
    const { svc, failure } = setup();
    const a = await svc.createProject({ name: 'A' });
    const b = await svc.createProject({ name: 'B', parent_id: a.id });
    const c = await svc.createProject({ name: 'C', parent_id: b.id });
    expect(await failure(svc.updateProject(a.id, { parent_id: c.id }))).toMatch(/dentro dele mesmo/);
    expect(await failure(svc.updateProject(a.id, { parent_id: a.id }))).toMatch(/dentro dele mesmo/);
    expect((await svc.updateProject(c.id, { parent_id: null })).parent_id).toBeNull();
  });

  it('remover o projeto não mexe nas tarefas', async () => {
    const { svc, store, tasks } = setup();
    const p = await svc.createProject({ name: 'P' });
    const t = await svc.createTask({ title: 'a', project_id: p.id });
    await svc.removeProject(p.id);
    expect((await tasks())[0].project_id).toBe(p.id); // continua apontando; a tela mostra como "sem projeto"
    const data = buildTasksData({
      tasks: await tasks(), taskTags: [], subtasks: [], projects: (await store.all('projects')) as ProjectRecord[], tags: [], savedFilters: [],
    });
    expect(data.items.find((i) => i.task.id === t.id)?.project).toBeNull();
  });
});

describe('filtros salvos', () => {
  it('guarda, recupera e remove', async () => {
    const { svc, store } = setup();
    const def = { filter: { ...EMPTY_FILTER, text: 'prova', priorities: [3] }, view: 'due' as const, sort: 'due' as const };
    const saved = await svc.saveFilter('  Provas  ', def);
    expect(parseSavedFilter(((await store.all('saved_filters')) as SavedFilterRecord[])[0])).toEqual({ id: saved.id, name: 'Provas', definition: def });
    await svc.removeSavedFilter(saved.id);
    const data = buildTasksData({ tasks: [], taskTags: [], subtasks: [], projects: [], tags: [], savedFilters: (await store.all('saved_filters')) as SavedFilterRecord[] });
    expect(data.savedFilters).toEqual([]);
  });
});
