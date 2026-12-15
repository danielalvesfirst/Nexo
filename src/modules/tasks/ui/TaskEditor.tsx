import { useLiveQuery } from 'dexie-react-hooks';
import { Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RecurrenceFields } from '../../../components/RecurrenceFields.tsx';
import { Button, inputClass } from '../../../components/ui.tsx';
import { db, store } from '../../../lib/app.ts';
import { errorMessage } from '../../../lib/errors.ts';
import { showToast } from '../../../lib/toast.ts';
import { useDebouncedSave } from '../../../lib/useDebouncedSave.ts';
import { utcIsoToZoned, zonedToUtcIso } from '../../../lib/zoned.ts';
import type { SubtaskRecord, TaskRecord, TaskStatus, TaskTagRecord } from '../../../types/records.ts';
import { buildProjectTree, flattenTree } from '../../projects/domain.ts';
import { taskInstant } from '../../reminders/domain.ts';
import { RemindersField } from '../../reminders/ui/RemindersField.tsx';
import { PRIORITY_LABEL, STATUS_LABEL } from '../domain.ts';
import { tasks } from '../service.ts';
import type { TaskPatch } from '../task-service.ts';
import { useTasksData } from './useTasksData.ts';

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const selectClass = 'block min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-[15px] text-ink';

function formatMinutes(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 === 0 ? `${h} h` : `${h} h ${m % 60} min`;
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      {children}
    </div>
  );
}

/** Abre sozinho quando a URL tem ?tarefa=<id>: funciona de qualquer tela. */
export function TaskEditorHost() {
  const [params, setParams] = useSearchParams();
  const id = params.get('tarefa');
  if (!id) return null;
  const close = () =>
    setParams(
      (p) => {
        p.delete('tarefa');
        return p;
      },
      { replace: true },
    );
  return <TaskEditor key={id} taskId={id} onClose={close} />;
}

function TaskEditor({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const task = useLiveQuery(async () => ((await store.get('tasks', taskId)) as TaskRecord | undefined) ?? null, [taskId], undefined);
  const data = useTasksData();
  const subtasks = useLiveQuery(
    async () =>
      ((await db.table('subtasks').where('task_id').equals(taskId).toArray()) as SubtaskRecord[]).filter((s) => !s.deleted_at).sort((a, b) => a.position - b.position),
    [taskId],
    [] as SubtaskRecord[],
  );
  const linkedTagIds = useLiveQuery(
    async () => ((await db.table('task_tags').where('task_id').equals(taskId).toArray()) as TaskTagRecord[]).filter((l) => !l.deleted_at).map((l) => l.tag_id),
    [taskId],
    [] as string[],
  );
  const [text, setText] = useState<{ title: string; description: string } | null>(null);
  const [tagText, setTagText] = useState('');
  const [subtaskText, setSubtaskText] = useState('');

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const textSaver = useDebouncedSave(async (value: { title: string; description: string }) => {
    if (value.title.trim() === '') return; // título vazio enquanto digita: espera
    try {
      await tasks.updateTask(taskId, value);
    } catch (error) {
      showToast(errorMessage(error));
    }
  });
  const save = useCallback(
    async (patch: TaskPatch) => {
      try {
        await tasks.updateTask(taskId, patch);
      } catch (error) {
        showToast(errorMessage(error));
      }
    },
    [taskId],
  );
  const attempt = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (error) {
      showToast(errorMessage(error));
    }
  };
  const closeDialog = () => dialogRef.current?.close();
  const finish = () => {
    textSaver.flush();
    onClose();
  };

  // Enquanto o usuário não digitou nada, mostra os valores da própria tarefa (sem piscar vazio); depois, o rascunho.
  const current = text ?? { title: task?.title ?? '', description: task?.description ?? '' };
  const tagById = new Map((data?.tags ?? []).map((t) => [t.id, t] as const));
  const projects = flattenTree(buildProjectTree(data?.projects ?? []));
  const planned = task?.planned_start ? utcIsoToZoned(task.planned_start) : null;
  const setPlanned = (date: string, time: string) => save({ planned_start: date ? zonedToUtcIso(date, time || '09:00') : null });
  const durations = task?.estimated_minutes && !DURATIONS.includes(task.estimated_minutes) ? [...DURATIONS, task.estimated_minutes].sort((a, b) => a - b) : DURATIONS;
  const statuses: TaskStatus[] = task?.status === 'inbox' ? ['inbox', 'todo', 'in_progress', 'done', 'archived'] : ['todo', 'in_progress', 'done', 'archived'];

  async function onAddTag(event: FormEvent) {
    event.preventDefault();
    if (tagText.trim() === '') return;
    await attempt(() => tasks.addTag(taskId, tagText));
    setTagText('');
  }
  async function onAddSubtask(event: FormEvent) {
    event.preventDefault();
    if (subtaskText.trim() === '') return;
    await attempt(() => tasks.addSubtask(taskId, subtaskText));
    setSubtaskText('');
  }
  async function onRemove() {
    await tasks.removeTask(taskId);
    showToast('Tarefa removida.', { actionLabel: 'Desfazer', onAction: () => void tasks.restoreTask(taskId) });
    closeDialog();
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={finish}
      onClick={(e) => {
        if (e.target === dialogRef.current) closeDialog();
      }}
      aria-label="Editar tarefa"
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto rounded-xl bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/45 max-md:mx-0 max-md:mb-0 max-md:mt-auto max-md:max-h-[92dvh] max-md:w-full max-md:max-w-none max-md:rounded-b-none"
    >
      <div className="nexo-rise p-5 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        {task === undefined || data === undefined ? (
          <p className="py-10 text-center text-ink-3" role="status">
            Carregando…
          </p>
        ) : task === null || task.deleted_at ? (
          <div className="py-8 text-center">
            <p className="font-serif text-xl font-semibold">Essa tarefa não existe mais.</p>
            <Button className="mt-5" onClick={closeDialog}>
              Fechar
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex items-start gap-2">
              <input
                aria-label="Título"
                className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-1 font-serif text-2xl font-semibold hover:border-line-strong focus:border-line-strong"
                value={current.title}
                maxLength={500}
                onChange={(e) => {
                  const next = { title: e.target.value, description: current.description };
                  setText(next);
                  textSaver.schedule(next);
                }}
              />
              <button type="button" onClick={closeDialog} aria-label="Fechar" className="grid size-11 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-sunk">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            {text !== null && current.title.trim() === '' && (
              <p className="-mt-3 text-sm text-bad" role="alert">
                O título não pode ficar vazio.
              </p>
            )}

            {task.status === 'inbox' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-sunk p-3 text-sm">
                <span>Esta tarefa ainda está na caixa de entrada.</span>
                <button type="button" onClick={() => void save({ status: 'todo' })} className="font-bold underline underline-offset-2">
                  Mover para tarefas
                </button>
              </div>
            )}

            <Field label="Descrição" htmlFor="task-description">
              <textarea
                id="task-description"
                className={`${inputClass} min-h-24`}
                rows={3}
                value={current.description}
                onChange={(e) => {
                  const next = { title: current.title, description: e.target.value };
                  setText(next);
                  textSaver.schedule(next);
                }}
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Status" htmlFor="task-status">
                <select id="task-status" className={selectClass} value={task.status} onChange={(e) => void save({ status: e.target.value as TaskStatus })}>
                  {statuses.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Prioridade" htmlFor="task-priority">
                <select id="task-priority" className={selectClass} value={task.priority} onChange={(e) => void save({ priority: Number(e.target.value) as TaskRecord['priority'] })}>
                  {[0, 1, 2, 3, 4].map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABEL[p]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Projeto" htmlFor="task-project">
                <select id="task-project" className={selectClass} value={task.project_id && data.projects.some((p) => p.id === task.project_id) ? task.project_id : ''} onChange={(e) => void save({ project_id: e.target.value || null })}>
                  <option value="">Sem projeto</option>
                  {projects.map(({ project, depth }) => (
                    <option key={project.id} value={project.id}>
                      {'\u00A0\u00A0'.repeat(depth)}
                      {project.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Prazo" htmlFor="task-due">
                <div className="flex gap-2">
                  <input id="task-due" type="date" className={selectClass} value={task.due_date ?? ''} onChange={(e) => void save({ due_date: e.target.value || null })} />
                  {task.due_date && (
                    <Button variant="quiet" aria-label="Limpar o prazo" onClick={() => void save({ due_date: null })}>
                      <X size={16} aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </Field>
              <Field label="Horário planejado" htmlFor="task-planned-date">
                <div className="flex gap-2">
                  <input id="task-planned-date" type="date" className={selectClass} value={planned?.date ?? ''} onChange={(e) => void setPlanned(e.target.value, planned?.time ?? '')} aria-label="Dia planejado" />
                  <input type="time" className={selectClass} value={planned?.time ?? ''} disabled={!planned} onChange={(e) => planned && void setPlanned(planned.date, e.target.value)} aria-label="Hora planejada" />
                </div>
              </Field>
              <Field label="Duração estimada" htmlFor="task-duration">
                <select id="task-duration" className={selectClass} value={task.estimated_minutes ?? ''} onChange={(e) => void save({ estimated_minutes: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Sem estimativa</option>
                  {durations.map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <RecurrenceFields
              idPrefix="task-rec"
              rule={task.recurrence_rule}
              onChange={(rule) => void save({ recurrence_rule: rule })}
              disabledReason={task.due_date ? null : 'Dê um prazo à tarefa para ela poder se repetir. Ao concluir, a próxima nasce sozinha.'}
            />

            <RemindersField
              targetType="task"
              targetId={taskId}
              disabledReason={task.status === 'done' || task.status === 'archived' ? 'Tarefa concluída não precisa de aviso.' : taskInstant(task) ? null : 'Dê um prazo ou um horário planejado à tarefa para ela poder avisar.'}
            />

            <Field label="Etiquetas" htmlFor="task-tag">
              <div className="flex flex-wrap items-center gap-2">
                {linkedTagIds.map((id) => {
                  const tag = tagById.get(id);
                  return tag ? (
                    <span key={id} className="inline-flex items-center rounded-full border border-line-strong pl-3 text-sm font-semibold">
                      #{tag.name}
                      <button type="button" aria-label={`Tirar a etiqueta ${tag.name}`} onClick={() => void attempt(() => tasks.removeTag(taskId, id))} className="grid size-9 place-items-center text-ink-3 hover:text-bad">
                        <X size={14} aria-hidden="true" />
                      </button>
                    </span>
                  ) : null;
                })}
              </div>
              <form onSubmit={onAddTag} className="mt-2 flex gap-2">
                <input id="task-tag" list="nexo-etiquetas" className={inputClass} value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="Nova etiqueta" maxLength={41} />
                <datalist id="nexo-etiquetas">
                  {(data?.tags ?? []).map((t) => (
                    <option key={t.id} value={t.name} />
                  ))}
                </datalist>
                <Button type="submit" variant="outline" disabled={tagText.trim() === ''}>
                  Adicionar
                </Button>
              </form>
            </Field>

            <Field label="Subtarefas">
              <ul className="border-t border-line">
                {subtasks.map((s) => (
                  <li key={s.id} className="flex items-center gap-1 border-b border-line">
                    <button type="button" role="checkbox" aria-checked={s.done === 1} aria-label={`${s.done === 1 ? 'Reabrir' : 'Concluir'}: ${s.title}`} onClick={() => void attempt(() => tasks.setSubtaskDone(s.id, s.done !== 1))} className="grid size-11 shrink-0 place-items-center">
                      <span className={`grid size-5 place-items-center rounded border-2 text-xs ${s.done === 1 ? 'border-ok bg-ok text-paper' : 'border-line-strong'}`}>{s.done === 1 ? '✓' : ''}</span>
                    </button>
                    <input
                      key={`${s.id}-${s.title}`}
                      aria-label="Título da subtarefa"
                      defaultValue={s.title}
                      maxLength={300}
                      onBlur={(e) => {
                        if (e.target.value.trim() !== '' && e.target.value !== s.title) void attempt(() => tasks.renameSubtask(s.id, e.target.value));
                        else e.target.value = s.title;
                      }}
                      className={`min-w-0 flex-1 bg-transparent py-2 ${s.done === 1 ? 'text-ink-3 line-through' : ''}`}
                    />
                    <button type="button" aria-label={`Remover a subtarefa ${s.title}`} onClick={() => void attempt(() => tasks.removeSubtask(s.id))} className="grid size-11 shrink-0 place-items-center text-ink-3 hover:text-bad">
                      <X size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <form onSubmit={onAddSubtask} className="mt-2 flex gap-2">
                <input className={inputClass} value={subtaskText} onChange={(e) => setSubtaskText(e.target.value)} placeholder="Nova subtarefa" aria-label="Nova subtarefa" maxLength={300} />
                <Button type="submit" variant="outline" disabled={subtaskText.trim() === ''}>
                  Adicionar
                </Button>
              </form>
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <Button variant="danger" onClick={() => void onRemove()}>
                <Trash2 size={16} aria-hidden="true" />
                Remover tarefa
              </Button>
              <Button onClick={closeDialog}>Pronto</Button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
