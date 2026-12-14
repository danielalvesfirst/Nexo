import { db, store } from '../../lib/app.ts';
import type { TaskRecord } from '../../types/records.ts';

/** Itens da caixa de entrada (sem os removidos), do mais novo para o mais antigo. */
export async function listInbox(): Promise<TaskRecord[]> {
  const rows = (await db.table('tasks').where('status').equals('inbox').toArray()) as TaskRecord[];
  return rows.filter((t) => !t.deleted_at).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export const getTask = (id: string) => store.get('tasks', id) as Promise<TaskRecord | undefined>;
export const saveTask = (record: TaskRecord) => store.write([{ table: 'tasks', record }]);
