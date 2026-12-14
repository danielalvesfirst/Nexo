import { addDays, diffDays } from '../../lib/dates.ts';
import type { ProjectRecord, SavedFilterRecord, SubtaskRecord, TagRecord, TaskRecord, TaskStatus, TaskTagRecord } from '../../types/records.ts';
import { projectScope } from '../projects/domain.ts';

export const STATUS_LABEL: Record<TaskStatus, string> = {
  inbox: 'Caixa de entrada',
  todo: 'A fazer',
  in_progress: 'Em andamento',
  done: 'Concluída',
  archived: 'Arquivada',
};
export const PRIORITY_LABEL = ['Sem prioridade', 'Baixa', 'Média', 'Alta', 'Urgente'] as const;
export const OPEN_STATUSES: TaskStatus[] = ['todo', 'in_progress'];
export const KANBAN_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'done'];
export const POSITION_GAP = 1024;

export function normalizeText(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

// ---------- filtros ----------
export type ViewKey = 'list' | 'due' | 'priority' | 'kanban';
export type SortKey = 'manual' | 'due' | 'priority' | 'created';
export type DueFilter = 'any' | 'overdue' | 'today' | 'next7' | 'none';

export interface TaskFilter {
  text: string;
  /** Vazio = só as abertas (a fazer e em andamento). */
  statuses: TaskStatus[];
  priorities: number[];
  /** 'any' = qualquer; null = sem projeto; id = o projeto e seus subprojetos. */
  projectId: string | null | 'any';
  /** A tarefa precisa ter todas. */
  tagIds: string[];
  due: DueFilter;
}

export const EMPTY_FILTER: TaskFilter = { text: '', statuses: [], priorities: [], projectId: 'any', tagIds: [], due: 'any' };

export const isFilterEmpty = (f: TaskFilter): boolean =>
  f.text.trim() === '' && f.statuses.length === 0 && f.priorities.length === 0 && f.projectId === 'any' && f.tagIds.length === 0 && f.due === 'any';

export interface SavedFilterDefinition {
  filter: TaskFilter;
  view: ViewKey;
  sort: SortKey;
}
export interface SavedFilter {
  id: string;
  name: string;
  definition: SavedFilterDefinition;
}

const STATUSES: TaskStatus[] = ['inbox', 'todo', 'in_progress', 'done', 'archived'];
const VIEWS: ViewKey[] = ['list', 'due', 'priority', 'kanban'];
const SORTS: SortKey[] = ['manual', 'due', 'priority', 'created'];
const DUES: DueFilter[] = ['any', 'overdue', 'today', 'next7', 'none'];

/** Aceita qualquer coisa vinda do JSON salvo e devolve um filtro válido (campos que faltam ou estão errados voltam ao padrão). */
export function sanitizeFilter(raw: unknown): TaskFilter {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return {
    text: typeof o.text === 'string' ? o.text : '',
    statuses: strings(o.statuses).filter((s): s is TaskStatus => (STATUSES as string[]).includes(s)),
    priorities: Array.isArray(o.priorities) ? o.priorities.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 4) : [],
    projectId: o.projectId === null ? null : typeof o.projectId === 'string' ? o.projectId : 'any',
    tagIds: strings(o.tagIds),
    due: (DUES as unknown[]).includes(o.due) ? (o.due as DueFilter) : 'any',
  };
}

export function parseSavedFilter(record: SavedFilterRecord): SavedFilter {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(record.definition);
  } catch {
    /* definição corrompida: vira um filtro vazio, não um erro */
  }
  const o = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  return {
    id: record.id,
    name: record.name,
    definition: {
      filter: sanitizeFilter(o.filter),
      view: (VIEWS as unknown[]).includes(o.view) ? (o.view as ViewKey) : 'list',
      sort: (SORTS as unknown[]).includes(o.sort) ? (o.sort as SortKey) : 'manual',
    },
  };
}

// ---------- dados prontos para as telas ----------
export interface TaskItem {
  task: TaskRecord;
  tagIds: string[];
  tagNames: string[];
  /** null se a tarefa não tem projeto ou o projeto foi removido. */
  project: ProjectRecord | null;
  subtasks: { done: number; total: number };
}

export interface TasksData {
  items: TaskItem[];
  projects: ProjectRecord[];
  tags: TagRecord[];
  savedFilters: SavedFilter[];
}

const live = <T extends { deleted_at: string | null }>(rows: T[]): T[] => rows.filter((r) => !r.deleted_at);

/** Junta tarefas, etiquetas, subtarefas e projetos (só o que não foi removido). A caixa de entrada fica de fora. */
export function buildTasksData(raw: {
  tasks: TaskRecord[];
  taskTags: TaskTagRecord[];
  subtasks: SubtaskRecord[];
  projects: ProjectRecord[];
  tags: TagRecord[];
  savedFilters: SavedFilterRecord[];
}): TasksData {
  const projects = live(raw.projects);
  const tags = live(raw.tags);
  const projectById = new Map(projects.map((p) => [p.id, p] as const));
  const tagById = new Map(tags.map((t) => [t.id, t] as const));
  const tagIdsByTask = new Map<string, string[]>();
  for (const link of live(raw.taskTags)) {
    if (!tagById.has(link.tag_id)) continue;
    const list = tagIdsByTask.get(link.task_id) ?? [];
    list.push(link.tag_id);
    tagIdsByTask.set(link.task_id, list);
  }
  const subStats = new Map<string, { done: number; total: number }>();
  for (const s of live(raw.subtasks)) {
    const st = subStats.get(s.task_id) ?? { done: 0, total: 0 };
    st.total += 1;
    if (s.done === 1) st.done += 1;
    subStats.set(s.task_id, st);
  }
  const items = live(raw.tasks)
    .filter((t) => t.status !== 'inbox')
    .map((task): TaskItem => {
      const tagIds = tagIdsByTask.get(task.id) ?? [];
      return {
        task,
        tagIds,
        tagNames: tagIds.map((id) => tagById.get(id)!.name),
        project: task.project_id ? (projectById.get(task.project_id) ?? null) : null,
        subtasks: subStats.get(task.id) ?? { done: 0, total: 0 },
      };
    });
  const savedFilters = live(raw.savedFilters)
    .filter((f) => f.entity === 'tasks')
    .sort((a, b) => a.position - b.position)
    .map(parseSavedFilter);
  return { items, projects, tags, savedFilters };
}

// ---------- aplicar filtro, ordenar, agrupar ----------
export function dueBucket(due: string | null, today: string): 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'none' {
  if (!due) return 'none';
  const d = diffDays(today, due);
  return d < 0 ? 'overdue' : d === 0 ? 'today' : d === 1 ? 'tomorrow' : d <= 7 ? 'week' : 'later';
}

export function filterItems(items: TaskItem[], filter: TaskFilter, today: string, projects: ProjectRecord[]): TaskItem[] {
  const wanted = filter.statuses.length > 0 ? filter.statuses : OPEN_STATUSES;
  const scope = typeof filter.projectId === 'string' && filter.projectId !== 'any' ? projectScope(filter.projectId, projects) : null;
  const tokens = normalizeText(filter.text).split(' ').filter(Boolean);
  const weekEnd = addDays(today, 6);
  return items.filter((item) => {
    const { task } = item;
    if (!wanted.includes(task.status)) return false;
    if (filter.priorities.length > 0 && !filter.priorities.includes(task.priority)) return false;
    if (filter.projectId === null && item.project !== null) return false;
    if (scope && !(item.project && scope.has(item.project.id))) return false;
    if (!filter.tagIds.every((id) => item.tagIds.includes(id))) return false;
    if (filter.due === 'overdue' && !(task.due_date && task.due_date < today)) return false;
    if (filter.due === 'today' && task.due_date !== today) return false;
    if (filter.due === 'next7' && !(task.due_date && task.due_date >= today && task.due_date <= weekEnd)) return false;
    if (filter.due === 'none' && task.due_date) return false;
    if (tokens.length > 0) {
      const hay = normalizeText([task.title, task.description ?? '', ...item.tagNames, item.project?.name ?? ''].join(' '));
      if (!tokens.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
}

const dueKey = (t: TaskRecord) => t.due_date ?? '9999-99-99';

export function sortItems(items: TaskItem[], by: SortKey): TaskItem[] {
  const manual = (a: TaskItem, b: TaskItem) => a.task.position - b.task.position || (a.task.created_at < b.task.created_at ? -1 : 1);
  const cmp: Record<SortKey, (a: TaskItem, b: TaskItem) => number> = {
    manual,
    due: (a, b) => (dueKey(a.task) < dueKey(b.task) ? -1 : dueKey(a.task) > dueKey(b.task) ? 1 : b.task.priority - a.task.priority || manual(a, b)),
    priority: (a, b) => b.task.priority - a.task.priority || (dueKey(a.task) < dueKey(b.task) ? -1 : dueKey(a.task) > dueKey(b.task) ? 1 : manual(a, b)),
    created: (a, b) => (a.task.created_at < b.task.created_at ? 1 : -1),
  };
  return [...items].sort(cmp[by]);
}

export interface Group {
  key: string;
  label: string;
  items: TaskItem[];
}

export function groupByDue(items: TaskItem[], today: string, by: SortKey = 'due'): Group[] {
  const order: [string, string][] = [
    ['overdue', 'Atrasadas'], ['today', 'Hoje'], ['tomorrow', 'Amanhã'], ['week', 'Próximos 7 dias'], ['later', 'Depois'], ['none', 'Sem prazo'],
  ];
  const sorted = sortItems(items, by);
  return order
    .map(([key, label]) => ({ key, label, items: sorted.filter((i) => dueBucket(i.task.due_date, today) === key) }))
    .filter((g) => g.items.length > 0);
}

export function groupByPriority(items: TaskItem[], by: SortKey = 'priority'): Group[] {
  const sorted = sortItems(items, by);
  return [4, 3, 2, 1, 0]
    .map((p) => ({ key: String(p), label: p === 0 ? 'Sem prioridade' : PRIORITY_LABEL[p], items: sorted.filter((i) => i.task.priority === p) }))
    .filter((g) => g.items.length > 0);
}

export function groupByStatus(items: TaskItem[], statuses: TaskStatus[]): Group[] {
  const sorted = sortItems(items, 'manual');
  return statuses.map((s) => ({ key: s, label: STATUS_LABEL[s], items: sorted.filter((i) => i.task.status === s) }));
}

// ---------- ordem manual (Kanban e listas) ----------
/** Posição entre dois vizinhos (média). Sem vizinho de um lado, abre espaço desse lado. */
export function positionBetween(prev: number | null, next: number | null): number {
  if (prev === null && next === null) return POSITION_GAP;
  if (prev === null) return (next as number) - POSITION_GAP;
  if (next === null) return prev + POSITION_GAP;
  return (prev + next) / 2;
}

/** Quando as médias sucessivas já não cabem na precisão do número, é hora de reespaçar a coluna. */
export const needsRebalance = (prev: number | null, next: number | null): boolean =>
  prev !== null && next !== null && Math.abs(next - prev) < 1e-6;
