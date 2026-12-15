import { describe, expect, it } from 'vitest';
import type { TaskRecord } from '../../types/records.ts';
import { buildTasksData } from '../tasks/domain.ts';
import { todayTasks } from './domain.ts';

let n = 0;
const task = (title: string, over: Partial<TaskRecord> = {}): TaskRecord => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, user_id: 'u1', created_at: '2026-11-01T00:00:00.000Z', updated_at: '2026-11-01T00:00:00.000Z',
  deleted_at: null, device_id: 'dev-a', title, description: null, status: 'todo', priority: 0, due_date: null, planned_start: null,
  estimated_minutes: null, project_id: null, position: n, recurrence_rule: null, completed_at: null, ...over,
});
const items = (tasks: TaskRecord[]) => buildTasksData({ tasks, taskTags: [], subtasks: [], projects: [], tags: [], savedFilters: [] }).items;
const titles = (list: { task: TaskRecord }[]) => list.map((i) => i.task.title);

describe('tarefas do painel Hoje', () => {
  const today = '2026-11-28';

  it('separa atrasadas (mais antiga primeiro) das de hoje (mais importante primeiro)', () => {
    const r = todayTasks(
      items([
        task('hoje baixa', { due_date: today, priority: 1 }),
        task('hoje urgente', { due_date: today, priority: 4 }),
        task('atrasada recente', { due_date: '2026-11-27' }),
        task('atrasada antiga', { due_date: '2026-11-10' }),
        task('amanhã', { due_date: '2026-11-29' }),
        task('sem prazo'),
      ]),
      today,
    );
    expect(titles(r.overdue)).toEqual(['atrasada antiga', 'atrasada recente']);
    expect(titles(r.dueToday)).toEqual(['hoje urgente', 'hoje baixa']);
  });

  it('só tarefas abertas: concluída, arquivada, removida e caixa de entrada ficam de fora; em andamento entra', () => {
    const r = todayTasks(
      items([
        task('feita', { due_date: today, status: 'done' }),
        task('arquivada', { due_date: today, status: 'archived' }),
        task('removida', { due_date: today, deleted_at: '2026-11-02T00:00:00.000Z' }),
        task('na caixa', { due_date: today, status: 'inbox' }),
        task('andando', { due_date: today, status: 'in_progress' }),
      ]),
      today,
    );
    expect(titles(r.dueToday)).toEqual(['andando']);
    expect(r.overdue).toEqual([]);
  });
});
