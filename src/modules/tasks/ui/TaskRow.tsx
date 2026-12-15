import { Check, Repeat } from 'lucide-react';
import { formatDueLabel } from '../../../lib/dates.ts';
import type { DueTone } from '../../../lib/dates.ts';
import { PRIORITY_LABEL } from '../domain.ts';
import type { TaskItem } from '../domain.ts';
import { useOpenTask } from './useOpenTask.ts';

const DUE_CLASS: Record<DueTone, string> = {
  overdue: 'font-semibold text-bad',
  today: 'rounded bg-mark px-1.5 font-semibold text-mark-ink', // o que vence hoje ganha o marca-texto
  soon: 'text-ink-2',
  normal: 'text-ink-3',
};
const PRIORITY_CLASS = ['', 'text-ink-3', 'text-ink-2', 'font-semibold text-warn', 'font-semibold text-bad'];

export function TaskRow({ item, today, onToggle }: { item: TaskItem; today: string; onToggle: (item: TaskItem) => void }) {
  const open = useOpenTask();
  const { task, project, tagNames, subtasks } = item;
  const done = task.status === 'done';
  const due = task.due_date ? formatDueLabel(task.due_date, today) : null;
  return (
    <li className="flex items-start gap-1 border-b border-line hover:bg-sunk/60">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={`${done ? 'Reabrir' : 'Concluir'}: ${task.title}`}
        onClick={() => onToggle(item)}
        className="grid size-11 shrink-0 place-items-center"
      >
        <span className={`grid size-6 place-items-center rounded-full border-2 ${done ? 'border-ok bg-ok text-paper' : 'border-line-strong'}`}>
          {done && <Check size={14} strokeWidth={3} aria-hidden="true" />}
        </span>
      </button>
      <button type="button" onClick={() => open(task.id)} className="min-w-0 flex-1 py-3 pr-2 text-left">
        <span className={`block break-words ${done ? 'text-ink-3 line-through' : ''}`}>{task.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {due && (
            <span className={DUE_CLASS[due.tone]}>
              {due.text}
              {task.recurrence_rule && <Repeat size={13} className="ml-1 inline" aria-label="Se repete" />}
            </span>
          )}
          {task.priority > 0 && <span className={PRIORITY_CLASS[task.priority]}>{PRIORITY_LABEL[task.priority]}</span>}
          {project && (
            <span className="inline-flex items-center gap-1.5 text-ink-3">
              <span className="size-2 rounded-full" style={{ background: project.color ?? 'var(--ink-3)' }} aria-hidden="true" />
              {project.name}
            </span>
          )}
          {subtasks.total > 0 && (
            <span className="text-ink-3">
              {subtasks.done}/{subtasks.total} subtarefas
            </span>
          )}
          {tagNames.map((name) => (
            <span key={name} className="text-ink-3">
              #{name}
            </span>
          ))}
        </span>
      </button>
    </li>
  );
}
