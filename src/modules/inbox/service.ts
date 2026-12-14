import { store } from '../../lib/app.ts';
import { createRecord, deleteRecord, updateRecord } from '../../lib/records.ts';
import { getRecordContext } from '../../services/session.ts';
import type { TaskRecord } from '../../types/records.ts';
import { normalizeTitle } from './domain.ts';
import { getTask, saveTask } from './repository.ts';

/** Captura rápida: qualquer ideia vira um item da caixa de entrada. Devolve null se o texto estava vazio. */
export async function captureIdea(raw: string): Promise<TaskRecord | null> {
  const title = normalizeTitle(raw);
  if (!title) return null;
  const ctx = await getRecordContext(store);
  const record = createRecord(ctx, {
    title, description: null, status: 'inbox', priority: 0, due_date: null, planned_start: null,
    estimated_minutes: null, project_id: null, position: 0, recurrence_rule: null, completed_at: null,
  }) as TaskRecord;
  await saveTask(record);
  return record;
}

export async function removeInboxItem(id: string): Promise<void> {
  const task = await getTask(id);
  if (!task || task.deleted_at) return;
  await saveTask(deleteRecord(await getRecordContext(store), task));
}

export async function restoreInboxItem(id: string): Promise<void> {
  const task = await getTask(id);
  if (!task || !task.deleted_at) return;
  await saveTask(updateRecord(await getRecordContext(store), task, { deleted_at: null }));
}
