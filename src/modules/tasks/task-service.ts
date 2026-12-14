import { isDate } from '../../lib/dates.ts';
import { ValidationError } from '../../lib/errors.ts';
import { taskTagId } from '../../lib/ids.ts';
import { changedFields, createRecord, deleteRecord, updateRecord } from '../../lib/records.ts';
import type { RecordContext } from '../../lib/records.ts';
import { isIsoDatetime } from '../../lib/validate.ts';
import type { SyncStore } from '../../services/sync/store.ts';
import type { SyncRecord } from '../../services/sync/types.ts';
import type { ProjectRecord, SavedFilterRecord, SubtaskRecord, TagRecord, TaskRecord, TaskStatus, TaskTagRecord } from '../../types/records.ts';
import type { TableName } from '../../types/tables.ts';
import { projectScope } from '../projects/domain.ts';
import { POSITION_GAP, needsRebalance, normalizeText, positionBetween } from './domain.ts';
import type { SavedFilterDefinition } from './domain.ts';

export interface NewTask {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: number;
  due_date?: string | null;
  planned_start?: string | null;
  estimated_minutes?: number | null;
  project_id?: string | null;
  tagIds?: string[];
}
export interface TaskPatch {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: number;
  due_date?: string | null;
  planned_start?: string | null;
  estimated_minutes?: number | null;
  project_id?: string | null;
  recurrence_rule?: string | null;
}
export interface NewProject {
  name: string;
  color?: string | null;
  icon?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  parent_id?: string | null;
}
export type ProjectPatch = Partial<NewProject>;

type Write = { table: TableName; record: SyncRecord };
const STATUSES: TaskStatus[] = ['inbox', 'todo', 'in_progress', 'done', 'archived'];
const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);

function cleanTitle(raw: string): string {
  const title = raw.replace(/\s+/g, ' ').trim();
  if (!title) throw new ValidationError('Dê um título à tarefa.');
  if (title.length > 500) throw new ValidationError('O título pode ter até 500 caracteres.');
  return title;
}

/** Confere os campos simples e devolve só o que mudou, já limpo. Checagens que dependem do banco ficam no serviço. */
function checkFields(p: TaskPatch): Partial<TaskRecord> {
  const c: Partial<TaskRecord> = {};
  if (p.title !== undefined) c.title = cleanTitle(p.title);
  if (p.description !== undefined) {
    const d = (p.description ?? '').trim();
    if (d.length > 20_000) throw new ValidationError('A descrição pode ter até 20 mil caracteres.');
    c.description = d === '' ? null : d;
  }
  if (p.priority !== undefined) {
    if (![0, 1, 2, 3, 4].includes(p.priority)) throw new ValidationError('Prioridade inválida.');
    c.priority = p.priority as TaskRecord['priority'];
  }
  if (p.due_date !== undefined) {
    if (p.due_date !== null && !isDate(p.due_date)) throw new ValidationError('Prazo inválido.');
    c.due_date = p.due_date;
  }
  if (p.planned_start !== undefined) {
    if (p.planned_start !== null && !isIsoDatetime(p.planned_start)) throw new ValidationError('Horário planejado inválido.');
    c.planned_start = p.planned_start;
  }
  if (p.estimated_minutes !== undefined) {
    const m = p.estimated_minutes;
    if (m !== null && !(Number.isInteger(m) && m >= 1 && m <= 1440)) throw new ValidationError('A duração deve ficar entre 1 e 1440 minutos.');
    c.estimated_minutes = m;
  }
  if (p.recurrence_rule !== undefined) c.recurrence_rule = p.recurrence_rule;
  if (p.status !== undefined && !STATUSES.includes(p.status)) throw new ValidationError('Status inválido.');
  return c;
}

export interface TasksServiceDeps {
  store: SyncStore;
  context: () => Promise<RecordContext>;
}

export function createTasksService({ store, context }: TasksServiceDeps) {
  // ---------- leitura (a escala pessoal permite ler a tabela inteira) ----------
  const allTasks = async () => (await store.all('tasks')) as TaskRecord[];
  const allProjects = async () => (await store.all('projects')) as ProjectRecord[];

  async function getTask(id: string): Promise<TaskRecord> {
    const t = (await store.get('tasks', id)) as TaskRecord | undefined;
    if (!t || t.deleted_at) throw new ValidationError('Essa tarefa não existe mais.');
    return t;
  }
  async function assertProject(id: string | null | undefined): Promise<void> {
    if (!id) return;
    const p = (await store.get('projects', id)) as ProjectRecord | undefined;
    if (!p || p.deleted_at) throw new ValidationError('Esse projeto não existe mais.');
  }
  async function nextPosition(status: TaskStatus): Promise<number> {
    const rows = live(await allTasks()).filter((t) => t.status === status);
    return rows.reduce((max, t) => Math.max(max, t.position), 0) + POSITION_GAP;
  }

  // ---------- etiquetas ----------
  async function findOrCreateTag(name: string): Promise<TagRecord> {
    const clean = name.replace(/\s+/g, ' ').trim().replace(/^#/, '');
    if (!clean) throw new ValidationError('Digite o nome da etiqueta.');
    if (clean.length > 40) throw new ValidationError('A etiqueta pode ter até 40 caracteres.');
    const key = normalizeText(clean);
    const same = live((await store.all('tags')) as TagRecord[])
      .filter((t) => normalizeText(t.name) === key)
      .sort((a, b) => (a.created_at < b.created_at ? -1 : 1)); // duplicatas de criação offline: usa sempre a mais antiga
    if (same[0]) return same[0];
    const record = createRecord(await context(), { name: clean, color: null }) as TagRecord;
    await store.write([{ table: 'tags', record }]);
    return record;
  }

  /** O vínculo etiqueta-tarefa tem id fixo (UUID v5): marcar de novo reaproveita o mesmo registro. */
  function linkRecord(ctx: RecordContext, links: TaskTagRecord[], taskId: string, tagId: string): TaskTagRecord | null {
    const id = taskTagId(taskId, tagId);
    const existing = links.find((l) => l.id === id);
    if (existing) return existing.deleted_at ? updateRecord(ctx, existing, { deleted_at: null }) : null;
    return { ...(createRecord(ctx, { task_id: taskId, tag_id: tagId }) as TaskTagRecord), id };
  }

  // ---------- tarefas ----------
  async function createTask(input: NewTask): Promise<TaskRecord> {
    const ctx = await context();
    const status = input.status ?? 'todo';
    const fields = checkFields({ ...input, status });
    await assertProject(input.project_id);
    const record = createRecord(ctx, {
      title: fields.title as string,
      description: fields.description ?? null,
      status,
      priority: fields.priority ?? 0,
      due_date: fields.due_date ?? null,
      planned_start: fields.planned_start ?? null,
      estimated_minutes: fields.estimated_minutes ?? null,
      project_id: input.project_id ?? null,
      position: await nextPosition(status),
      recurrence_rule: null,
      completed_at: status === 'done' ? ctx.now() : null,
    }) as TaskRecord;
    const writes: Write[] = [{ table: 'tasks', record }];
    for (const tagId of new Set(input.tagIds ?? [])) {
      const link = linkRecord(ctx, [], record.id, tagId);
      if (link) writes.push({ table: 'task_tags', record: link });
    }
    await store.write(writes);
    return record;
  }

  async function updateTask(id: string, patch: TaskPatch): Promise<TaskRecord> {
    const ctx = await context();
    const current = await getTask(id);
    const changes = checkFields(patch);
    if (patch.project_id !== undefined) {
      await assertProject(patch.project_id);
      changes.project_id = patch.project_id;
    }
    if (patch.status !== undefined && patch.status !== current.status) {
      changes.status = patch.status;
      changes.completed_at = patch.status === 'done' ? ctx.now() : null;
      changes.position = await nextPosition(patch.status);
    }
    const effective = changedFields(current, changes);
    if (Object.keys(effective).length === 0) return current;
    const next = updateRecord(ctx, current, effective);
    await store.write([{ table: 'tasks', record: next }]);
    return next;
  }

  /** Kanban: coloca a tarefa em `status`, antes de `beforeId` (ou no fim da coluna se for null). */
  async function moveTask(id: string, status: TaskStatus, beforeId: string | null): Promise<TaskRecord> {
    const ctx = await context();
    const current = await getTask(id);
    if (beforeId === id) return current;
    const column = live(await allTasks())
      .filter((t) => t.status === status && t.id !== id)
      .sort((a, b) => a.position - b.position);
    const found = beforeId ? column.findIndex((t) => t.id === beforeId) : -1;
    const index = found >= 0 ? found : column.length;
    const prev = column[index - 1]?.position ?? null;
    const next = column[index]?.position ?? null;
    const statusChanges: Partial<TaskRecord> =
      status === current.status ? {} : { status, completed_at: status === 'done' ? ctx.now() : null };

    if (needsRebalance(prev, next)) {
      const order = [...column.slice(0, index), current, ...column.slice(index)];
      const writes: Write[] = [];
      order.forEach((t, i) => {
        const position = (i + 1) * POSITION_GAP;
        if (t.id === id) writes.push({ table: 'tasks', record: updateRecord(ctx, t, { ...statusChanges, position }) });
        else if (t.position !== position) writes.push({ table: 'tasks', record: updateRecord(ctx, t, { position }) });
      });
      await store.write(writes);
      return (await store.get('tasks', id)) as TaskRecord;
    }
    const record = updateRecord(ctx, current, { ...statusChanges, position: positionBetween(prev, next) });
    await store.write([{ table: 'tasks', record }]);
    return record;
  }

  async function removeTask(id: string): Promise<void> {
    const t = (await store.get('tasks', id)) as TaskRecord | undefined;
    if (!t || t.deleted_at) return;
    await store.write([{ table: 'tasks', record: deleteRecord(await context(), t) }]);
  }
  async function restoreTask(id: string): Promise<void> {
    const t = (await store.get('tasks', id)) as TaskRecord | undefined;
    if (!t || !t.deleted_at) return;
    await store.write([{ table: 'tasks', record: updateRecord(await context(), t, { deleted_at: null }) }]);
  }

  /** Caixa de entrada → tarefa. */
  async function convertInboxItem(id: string, patch: TaskPatch = {}): Promise<TaskRecord> {
    const t = await getTask(id);
    if (t.status !== 'inbox') throw new ValidationError('Esse item já não está na caixa de entrada.');
    return updateTask(id, { ...patch, status: patch.status && patch.status !== 'inbox' ? patch.status : 'todo' });
  }

  // ---------- etiquetas da tarefa ----------
  async function addTag(taskId: string, name: string): Promise<TagRecord> {
    await getTask(taskId);
    const tag = await findOrCreateTag(name);
    const link = linkRecord(await context(), (await store.all('task_tags')) as TaskTagRecord[], taskId, tag.id);
    if (link) await store.write([{ table: 'task_tags', record: link }]);
    return tag;
  }
  async function removeTag(taskId: string, tagId: string): Promise<void> {
    const link = ((await store.all('task_tags')) as TaskTagRecord[]).find((l) => l.id === taskTagId(taskId, tagId));
    if (link && !link.deleted_at) await store.write([{ table: 'task_tags', record: deleteRecord(await context(), link) }]);
  }

  // ---------- subtarefas ----------
  async function addSubtask(taskId: string, title: string): Promise<SubtaskRecord> {
    await getTask(taskId);
    const clean = title.replace(/\s+/g, ' ').trim();
    if (!clean) throw new ValidationError('Dê um título à subtarefa.');
    if (clean.length > 300) throw new ValidationError('A subtarefa pode ter até 300 caracteres.');
    const siblings = live((await store.all('subtasks')) as SubtaskRecord[]).filter((s) => s.task_id === taskId);
    const position = siblings.reduce((m, s) => Math.max(m, s.position), 0) + POSITION_GAP;
    const record = createRecord(await context(), { task_id: taskId, title: clean, done: 0, position }) as SubtaskRecord;
    await store.write([{ table: 'subtasks', record }]);
    return record;
  }
  async function changeSubtask(id: string, changes: Partial<SubtaskRecord>): Promise<void> {
    const s = (await store.get('subtasks', id)) as SubtaskRecord | undefined;
    if (!s || s.deleted_at) return;
    const effective = changedFields(s, changes);
    if (Object.keys(effective).length === 0) return;
    await store.write([{ table: 'subtasks', record: updateRecord(await context(), s, effective) }]);
  }
  const setSubtaskDone = (id: string, done: boolean) => changeSubtask(id, { done: done ? 1 : 0 });
  async function renameSubtask(id: string, title: string): Promise<void> {
    const clean = title.replace(/\s+/g, ' ').trim();
    if (!clean) throw new ValidationError('Dê um título à subtarefa.');
    await changeSubtask(id, { title: clean.slice(0, 300) });
  }
  async function removeSubtask(id: string): Promise<void> {
    const s = (await store.get('subtasks', id)) as SubtaskRecord | undefined;
    if (s && !s.deleted_at) await store.write([{ table: 'subtasks', record: deleteRecord(await context(), s) }]);
  }

  // ---------- projetos ----------
  function checkProject(p: ProjectPatch): Partial<ProjectRecord> {
    const c: Partial<ProjectRecord> = {};
    if (p.name !== undefined) {
      const name = p.name.replace(/\s+/g, ' ').trim();
      if (!name) throw new ValidationError('Dê um nome ao projeto.');
      if (name.length > 80) throw new ValidationError('O nome do projeto pode ter até 80 caracteres.');
      c.name = name;
    }
    if (p.color !== undefined) {
      if (p.color !== null && !/^#[0-9a-fA-F]{6}$/.test(p.color)) throw new ValidationError('Cor inválida.');
      c.color = p.color;
    }
    if (p.icon !== undefined) {
      if (p.icon !== null && !/^[A-Za-z0-9]{1,30}$/.test(p.icon)) throw new ValidationError('Ícone inválido.');
      c.icon = p.icon;
    }
    for (const key of ['start_date', 'end_date'] as const) {
      const v = p[key];
      if (v !== undefined) {
        if (v !== null && !isDate(v)) throw new ValidationError(key === 'start_date' ? 'Data de início inválida.' : 'Data de fim inválida.');
        c[key] = v;
      }
    }
    return c;
  }
  const checkRange = (start: string | null | undefined, end: string | null | undefined) => {
    if (start && end && end < start) throw new ValidationError('O fim do projeto não pode ser antes do início.');
  };

  async function createProject(input: NewProject): Promise<ProjectRecord> {
    const fields = checkProject(input);
    checkRange(fields.start_date, fields.end_date);
    if (input.parent_id) {
      const parent = (await store.get('projects', input.parent_id)) as ProjectRecord | undefined;
      if (!parent || parent.deleted_at) throw new ValidationError('O projeto pai não existe mais.');
    }
    const record = createRecord(await context(), {
      name: fields.name as string, color: fields.color ?? null, icon: fields.icon ?? null,
      parent_id: input.parent_id ?? null, start_date: fields.start_date ?? null, end_date: fields.end_date ?? null,
    }) as ProjectRecord;
    await store.write([{ table: 'projects', record }]);
    return record;
  }

  async function updateProject(id: string, patch: ProjectPatch): Promise<ProjectRecord> {
    const current = (await store.get('projects', id)) as ProjectRecord | undefined;
    if (!current || current.deleted_at) throw new ValidationError('Esse projeto não existe mais.');
    const changes = checkProject(patch);
    checkRange(changes.start_date !== undefined ? changes.start_date : current.start_date, changes.end_date !== undefined ? changes.end_date : current.end_date);
    if (patch.parent_id !== undefined) {
      if (patch.parent_id !== null) {
        const projects = live(await allProjects());
        if (!projects.some((p) => p.id === patch.parent_id)) throw new ValidationError('O projeto pai não existe mais.');
        if (projectScope(id, projects).has(patch.parent_id)) throw new ValidationError('Um projeto não pode ficar dentro dele mesmo nem de um subprojeto.');
      }
      changes.parent_id = patch.parent_id;
    }
    const effective = changedFields(current, changes);
    if (Object.keys(effective).length === 0) return current;
    const next = updateRecord(await context(), current, effective);
    await store.write([{ table: 'projects', record: next }]);
    return next;
  }

  /** Remove só o projeto. As tarefas continuam existindo (passam a aparecer sem projeto). */
  async function removeProject(id: string): Promise<void> {
    const p = (await store.get('projects', id)) as ProjectRecord | undefined;
    if (p && !p.deleted_at) await store.write([{ table: 'projects', record: deleteRecord(await context(), p) }]);
  }

  // ---------- filtros salvos ----------
  async function saveFilter(name: string, definition: SavedFilterDefinition): Promise<SavedFilterRecord> {
    const clean = name.replace(/\s+/g, ' ').trim();
    if (!clean) throw new ValidationError('Dê um nome ao filtro.');
    if (clean.length > 60) throw new ValidationError('O nome do filtro pode ter até 60 caracteres.');
    const ctx = await context();
    const record = createRecord(ctx, {
      name: clean, entity: 'tasks', definition: JSON.stringify(definition), position: Date.parse(ctx.now()),
    }) as SavedFilterRecord;
    await store.write([{ table: 'saved_filters', record }]);
    return record;
  }
  async function removeSavedFilter(id: string): Promise<void> {
    const f = (await store.get('saved_filters', id)) as SavedFilterRecord | undefined;
    if (f && !f.deleted_at) await store.write([{ table: 'saved_filters', record: deleteRecord(await context(), f) }]);
  }

  return {
    createTask, updateTask, moveTask, removeTask, restoreTask, convertInboxItem,
    findOrCreateTag, addTag, removeTag,
    addSubtask, setSubtaskDone, renameSubtask, removeSubtask,
    createProject, updateProject, removeProject,
    saveFilter, removeSavedFilter,
  };
}

export type TasksService = ReturnType<typeof createTasksService>;
