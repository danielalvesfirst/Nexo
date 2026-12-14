import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../lib/app.ts';
import type { ProjectRecord, SavedFilterRecord, SubtaskRecord, TagRecord, TaskRecord, TaskTagRecord } from '../../../types/records.ts';
import { buildTasksData } from '../domain.ts';
import type { TasksData } from '../domain.ts';

/** Tarefas, etiquetas, projetos e filtros salvos, já juntos. Atualiza sozinho a cada gravação (inclusive as que chegam do servidor). */
export function useTasksData(): TasksData | undefined {
  return useLiveQuery(
    async () =>
      buildTasksData({
        tasks: (await db.table('tasks').toArray()) as TaskRecord[],
        taskTags: (await db.table('task_tags').toArray()) as TaskTagRecord[],
        subtasks: (await db.table('subtasks').toArray()) as SubtaskRecord[],
        projects: (await db.table('projects').toArray()) as ProjectRecord[],
        tags: (await db.table('tags').toArray()) as TagRecord[],
        savedFilters: (await db.table('saved_filters').toArray()) as SavedFilterRecord[],
      }),
    [],
    undefined,
  );
}
