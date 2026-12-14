import { describe, expect, it } from 'vitest';
import { createRecord } from '../../lib/records.ts';
import type { RecordContext } from '../../lib/records.ts';
import { at, taskFields } from '../../services/sync/testing.ts';
import type { ProjectRecord, SavedFilterRecord, SubtaskRecord, TagRecord, TaskRecord, TaskTagRecord } from '../../types/records.ts';
import { buildProjectTree, flattenTree, projectProgress, projectScope } from '../projects/domain.ts';
import {
  EMPTY_FILTER, buildTasksData, filterItems, groupByDue, groupByPriority, groupByStatus, needsRebalance, normalizeText,
  parseSavedFilter, positionBetween, sanitizeFilter, sortItems,
} from './domain.ts';
import type { TaskFilter } from './domain.ts';

const TODAY = '2026-11-28';
let n = 0;
const ctx: RecordContext = { userId: 'u', deviceId: 'd', now: () => at(0), newId: () => `id-${++n}` };
const task = (title: string, over: Record<string, unknown> = {}) => createRecord(ctx, taskFields(title, { status: 'todo', ...over })) as TaskRecord;
const project = (name: string, over: Record<string, unknown> = {}) =>
  createRecord(ctx, { name, color: null, icon: null, parent_id: null, start_date: null, end_date: null, ...over }) as ProjectRecord;
const tag = (name: string) => createRecord(ctx, { name, color: null }) as TagRecord;
const link = (taskId: string, tagId: string) => createRecord(ctx, { task_id: taskId, tag_id: tagId }) as TaskTagRecord;
const sub = (taskId: string, done: 0 | 1) => createRecord(ctx, { task_id: taskId, title: 's', done, position: 1 }) as SubtaskRecord;

function world() {
  const faculdade = project('Faculdade');
  const calculo = project('Cálculo', { parent_id: faculdade.id });
  const casa = project('Casa');
  const estudo = tag('estudo');
  const urgente = tag('urgente');
  const t1 = task('Lista de exercícios de cálculo', { project_id: calculo.id, due_date: '2026-11-27', priority: 3 });
  const t2 = task('Comprar café', { project_id: casa.id, due_date: TODAY });
  const t3 = task('Ler capítulo 4', { project_id: faculdade.id, due_date: '2026-12-02', priority: 1, status: 'in_progress' });
  const t4 = task('Pagar internet', { due_date: '2026-12-20', priority: 4 });
  const t5 = task('Ideia sem prazo');
  const t6 = task('Já feita', { status: 'done', project_id: casa.id });
  const inbox = task('Na caixa de entrada', { status: 'inbox' });
  const removed = { ...task('Removida'), deleted_at: at(1) } as TaskRecord;
  const data = buildTasksData({
    tasks: [t1, t2, t3, t4, t5, t6, inbox, removed],
    taskTags: [link(t1.id, estudo.id), link(t1.id, urgente.id), link(t3.id, estudo.id), { ...link(t2.id, estudo.id), deleted_at: at(2) } as TaskTagRecord],
    subtasks: [sub(t1.id, 1), sub(t1.id, 0), { ...sub(t1.id, 0), deleted_at: at(3) } as SubtaskRecord],
    projects: [faculdade, calculo, casa],
    tags: [estudo, urgente],
    savedFilters: [],
  });
  return { data, faculdade, calculo, casa, estudo, urgente, t1, t2, t3, t4, t5, t6 };
}
const titles = (items: { task: TaskRecord }[]) => items.map((i) => i.task.title);
const f = (over: Partial<TaskFilter>): TaskFilter => ({ ...EMPTY_FILTER, ...over });

describe('dados das telas', () => {
  it('monta etiquetas, subtarefas e projetos; deixa de fora removidos e a caixa de entrada', () => {
    const { data, t1, t2 } = world();
    expect(data.items).toHaveLength(6); // sem a removida e sem a da caixa de entrada
    const i1 = data.items.find((i) => i.task.id === t1.id)!;
    expect(i1.tagNames.sort()).toEqual(['estudo', 'urgente']);
    expect(i1.subtasks).toEqual({ done: 1, total: 2 });
    expect(i1.project?.name).toBe('Cálculo');
    expect(data.items.find((i) => i.task.id === t2.id)!.tagIds).toEqual([]); // vínculo removido não conta
  });
});

describe('filtros', () => {
  const { data } = world();
  const run = (filter: TaskFilter) => titles(filterItems(data.items, filter, TODAY, data.projects));

  it('sem filtro mostra só as abertas', () => {
    expect(run(EMPTY_FILTER).sort()).toEqual(['Comprar café', 'Ideia sem prazo', 'Lista de exercícios de cálculo', 'Ler capítulo 4', 'Pagar internet'].sort());
    expect(run(f({ statuses: ['done'] }))).toEqual(['Já feita']);
  });
  it('por prazo', () => {
    expect(run(f({ due: 'overdue' }))).toEqual(['Lista de exercícios de cálculo']);
    expect(run(f({ due: 'today' }))).toEqual(['Comprar café']);
    expect(run(f({ due: 'next7' })).sort()).toEqual(['Comprar café', 'Ler capítulo 4'].sort());
    expect(run(f({ due: 'none' }))).toEqual(['Ideia sem prazo']);
  });
  it('por projeto inclui os subprojetos; "sem projeto" pega só as soltas', () => {
    const { faculdade } = world();
    const ids = data.projects.find((p) => p.name === 'Faculdade')!.id;
    expect(faculdade.name).toBe('Faculdade');
    expect(run(f({ projectId: ids })).sort()).toEqual(['Ler capítulo 4', 'Lista de exercícios de cálculo'].sort());
    expect(run(f({ projectId: null })).sort()).toEqual(['Ideia sem prazo', 'Pagar internet'].sort());
  });
  it('etiquetas exigem todas, prioridade e status combinam', () => {
    const estudo = data.tags.find((t) => t.name === 'estudo')!.id;
    const urgente = data.tags.find((t) => t.name === 'urgente')!.id;
    expect(run(f({ tagIds: [estudo] })).sort()).toEqual(['Ler capítulo 4', 'Lista de exercícios de cálculo'].sort());
    expect(run(f({ tagIds: [estudo, urgente] }))).toEqual(['Lista de exercícios de cálculo']);
    expect(run(f({ priorities: [3, 4] })).sort()).toEqual(['Lista de exercícios de cálculo', 'Pagar internet'].sort());
    expect(run(f({ statuses: ['in_progress'], tagIds: [estudo] }))).toEqual(['Ler capítulo 4']);
  });
  it('a busca ignora acento e caixa, e olha título, etiqueta e projeto', () => {
    expect(run(f({ text: 'CALCULO' }))).toEqual(['Lista de exercícios de cálculo']);
    expect(run(f({ text: 'exercicios calculo' }))).toEqual(['Lista de exercícios de cálculo']);
    expect(run(f({ text: 'urgente' }))).toEqual(['Lista de exercícios de cálculo']); // pela etiqueta
    expect(run(f({ text: 'casa' }))).toEqual(['Comprar café']); // pelo projeto
    expect(run(f({ text: 'xyz' }))).toEqual([]);
    expect(normalizeText('  Ação  Café ')).toBe('acao cafe');
  });
});

describe('ordenar e agrupar', () => {
  const { data } = world();
  const open = filterItems(data.items, EMPTY_FILTER, TODAY, data.projects);
  it('por prazo, em grupos na ordem certa', () => {
    const groups = groupByDue(open, TODAY);
    expect(groups.map((g) => g.label)).toEqual(['Atrasadas', 'Hoje', 'Próximos 7 dias', 'Depois', 'Sem prazo']);
    expect(titles(groups[3].items)).toEqual(['Pagar internet']);
  });
  it('por prioridade, da mais alta à sem prioridade', () => {
    const groups = groupByPriority(open);
    expect(groups.map((g) => g.label)).toEqual(['Urgente', 'Alta', 'Baixa', 'Sem prioridade']);
  });
  it('sem prazo vai por último na ordenação por prazo, e prioridade desempata', () => {
    expect(titles(sortItems(open, 'due'))).toEqual(['Lista de exercícios de cálculo', 'Comprar café', 'Ler capítulo 4', 'Pagar internet', 'Ideia sem prazo']);
    expect(titles(sortItems(open, 'priority'))[0]).toBe('Pagar internet');
  });
  it('colunas do Kanban pela ordem manual', () => {
    const cols = groupByStatus(data.items, ['todo', 'in_progress', 'done']);
    expect(cols.map((c) => c.items.length)).toEqual([4, 1, 1]);
  });
});

describe('ordem manual', () => {
  it('calcula a posição entre vizinhos e abre espaço nas pontas', () => {
    expect(positionBetween(null, null)).toBe(1024);
    expect(positionBetween(null, 1024)).toBe(0);
    expect(positionBetween(2048, null)).toBe(3072);
    expect(positionBetween(1024, 2048)).toBe(1536);
    expect(needsRebalance(1, 1 + 1e-9)).toBe(true);
    expect(needsRebalance(1024, 2048)).toBe(false);
    expect(needsRebalance(null, 5)).toBe(false);
  });
});

describe('filtros salvos', () => {
  const rec = (definition: string) => createRecord(ctx, { name: 'Meu filtro', entity: 'tasks', definition, position: 1 }) as SavedFilterRecord;
  it('guarda e recupera; definição corrompida ou incompleta vira filtro válido, não erro', () => {
    const def = { filter: f({ text: 'a', priorities: [3], projectId: null, due: 'today' }), view: 'kanban', sort: 'due' };
    expect(parseSavedFilter(rec(JSON.stringify(def))).definition).toEqual(def);
    expect(parseSavedFilter(rec('{quebrado')).definition).toEqual({ filter: EMPTY_FILTER, view: 'list', sort: 'manual' });
    expect(parseSavedFilter(rec('{"filter":{"priorities":[9,2],"due":"nunca","statuses":["x","done"]},"view":"x"}')).definition).toEqual({
      filter: f({ priorities: [2], statuses: ['done'] }), view: 'list', sort: 'manual',
    });
    expect(sanitizeFilter(null)).toEqual(EMPTY_FILTER);
  });
});

describe('projetos', () => {
  it('árvore: subprojeto dentro do pai; órfão vira raiz; ciclo é quebrado', () => {
    const a = project('A');
    const b = project('B', { parent_id: a.id });
    const orphan = project('Órfão', { parent_id: 'removido' });
    const tree = buildProjectTree([b, orphan, a]);
    expect(tree.map((x) => x.project.name)).toEqual(['A', 'Órfão']);
    expect(flattenTree(tree).map((x) => `${x.depth}:${x.project.name}`)).toEqual(['0:A', '1:B', '0:Órfão']);

    const x = project('X');
    const y = project('Y', { parent_id: x.id });
    const loopX = { ...x, parent_id: y.id } as ProjectRecord; // X dentro de Y dentro de X
    expect(buildProjectTree([loopX, y]).map((r) => r.project.name).length).toBeGreaterThan(0);
    expect(projectScope(a.id, [a, b, orphan])).toEqual(new Set([a.id, b.id]));
  });
  it('progresso: conta o projeto e os subprojetos; arquivadas e removidas não entram', () => {
    const a = project('A');
    const b = project('B', { parent_id: a.id });
    const tasks = [
      task('1', { project_id: a.id, status: 'done' }), task('2', { project_id: b.id }), task('3', { project_id: b.id, status: 'in_progress' }),
      task('4', { project_id: a.id, status: 'archived' }), { ...task('5', { project_id: a.id }), deleted_at: at(1) } as TaskRecord,
      task('6', { project_id: b.id, status: 'done' }),
    ];
    expect(projectProgress(a.id, [a, b], tasks)).toEqual({ done: 2, total: 4, ratio: 0.5 });
    expect(projectProgress(b.id, [a, b], tasks)).toEqual({ done: 1, total: 3, ratio: 1 / 3 });
    expect(projectProgress(project('vazio').id, [a, b], tasks)).toEqual({ done: 0, total: 0, ratio: 0 });
  });
});
