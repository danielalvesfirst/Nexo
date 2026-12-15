import type { TaskItem } from '../tasks/domain.ts';
import { OPEN_STATUSES } from '../tasks/domain.ts';

export interface TodayTasks {
  /** Prazo antes de hoje, a mais antiga primeiro. */
  overdue: TaskItem[];
  /** Prazo hoje, as mais importantes primeiro. */
  dueToday: TaskItem[];
}

/** Tarefas abertas (a fazer e em andamento) com prazo vencido ou para hoje. */
export function todayTasks(items: TaskItem[], today: string): TodayTasks {
  const open = items.filter((i) => OPEN_STATUSES.includes(i.task.status) && i.task.due_date !== null);
  const byImportance = (a: TaskItem, b: TaskItem) => b.task.priority - a.task.priority || a.task.position - b.task.position;
  const overdue = open
    .filter((i) => (i.task.due_date as string) < today)
    .sort((a, b) => ((a.task.due_date as string) < (b.task.due_date as string) ? -1 : (a.task.due_date as string) > (b.task.due_date as string) ? 1 : byImportance(a, b)));
  const dueToday = open.filter((i) => i.task.due_date === today).sort(byImportance);
  return { overdue, dueToday };
}
