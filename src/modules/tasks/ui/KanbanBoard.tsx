import { useState } from 'react';
import { formatDueLabel } from '../../../lib/dates.ts';
import { errorMessage } from '../../../lib/errors.ts';
import { showToast } from '../../../lib/toast.ts';
import { KANBAN_STATUSES, PRIORITY_LABEL, STATUS_LABEL } from '../domain.ts';
import type { Group, TaskItem } from '../domain.ts';
import { tasks } from '../service.ts';
import type { TaskStatus } from '../../../types/records.ts';
import { useOpenTask } from './useOpenTask.ts';

const DONE_LIMIT = 15;

/** Colunas por status. No notebook, arraste os cartões; em qualquer aparelho, use o seletor "Mover para". */
export function KanbanBoard({ groups, today }: { groups: Group[]; today: string }) {
  const open = useOpenTask();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overColumn, setOverColumn] = useState<string | null>(null);

  async function move(id: string, status: TaskStatus, beforeId: string | null) {
    try {
      await tasks.moveTask(id, status, beforeId);
    } catch (error) {
      showToast(errorMessage(error));
    }
  }
  function drop(status: TaskStatus, beforeId: string | null) {
    const id = dragId;
    setDragId(null);
    setOverColumn(null);
    if (id) void move(id, status, beforeId);
  }

  return (
    <div className="-mx-5 flex snap-x gap-4 overflow-x-auto px-5 pb-4 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
      {groups.map((group) => {
        const status = group.key as TaskStatus;
        const shown = status === 'done'
          ? [...group.items].sort((a, b) => ((b.task.completed_at ?? '') < (a.task.completed_at ?? '') ? -1 : 1)).slice(0, DONE_LIMIT)
          : group.items;
        return (
          <section
            key={group.key}
            aria-labelledby={`coluna-${group.key}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOverColumn(group.key);
            }}
            onDragLeave={() => setOverColumn((c) => (c === group.key ? null : c))}
            onDrop={(e) => {
              e.preventDefault();
              drop(status, null);
            }}
            className={`min-w-[82%] snap-center rounded-lg bg-sunk/50 p-3 md:min-w-0 ${overColumn === group.key ? 'ring-2 ring-ink' : ''}`}
          >
            <h2 id={`coluna-${group.key}`} className="mb-3 flex items-baseline justify-between text-lg">
              <span>{group.label}</span>
              <span className="font-sans text-sm font-normal text-ink-3">{group.items.length}</span>
            </h2>
            <ul className="flex flex-col gap-2">
              {shown.map((item: TaskItem) => {
                const { task, project } = item;
                const due = task.due_date ? formatDueLabel(task.due_date, today) : null;
                return (
                  <li
                    key={task.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', task.id);
                      setDragId(task.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverColumn(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      drop(status, task.id); // solta em cima de um cartão: entra antes dele
                    }}
                    className={`rounded-md border border-line bg-surface p-3 ${dragId === task.id ? 'opacity-40' : ''}`}
                  >
                    <button type="button" onClick={() => open(task.id)} className="block w-full text-left">
                      <span className={`block break-words ${status === 'done' ? 'text-ink-3 line-through' : ''}`}>{task.title}</span>
                      <span className="mt-1 flex flex-wrap gap-x-3 text-sm text-ink-3">
                        {due && <span className={due.tone === 'overdue' ? 'font-semibold text-bad' : ''}>{due.text}</span>}
                        {task.priority > 0 && <span>{PRIORITY_LABEL[task.priority]}</span>}
                        {project && <span>{project.name}</span>}
                      </span>
                    </button>
                    <select
                      aria-label={`Mover "${task.title}" para`}
                      value={task.status}
                      onChange={(e) => void move(task.id, e.target.value as TaskStatus, null)}
                      className="mt-2 min-h-9 rounded border border-line bg-paper px-2 text-sm text-ink-2"
                    >
                      {KANBAN_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
            {group.items.length === 0 && <p className="py-6 text-center text-sm text-ink-3">Solte uma tarefa aqui</p>}
            {status === 'done' && group.items.length > DONE_LIMIT && (
              <p className="pt-3 text-center text-sm text-ink-3">Mostrando as {DONE_LIMIT} últimas concluídas.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
