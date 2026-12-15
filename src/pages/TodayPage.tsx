import { useLiveQuery } from 'dexie-react-hooks';
import { MapPin, Repeat } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../components/ui.tsx';
import { formatToday, greeting } from '../lib/format.ts';
import type { Occurrence } from '../modules/agenda/domain.ts';
import { EventEditor } from '../modules/agenda/ui/EventEditor.tsx';
import type { EditorTarget } from '../modules/agenda/ui/EventEditor.tsx';
import { useOccurrences } from '../modules/agenda/ui/useAgendaData.ts';
import { listInbox } from '../modules/inbox/repository.ts';
import { CaptureForm } from '../modules/inbox/ui/CaptureForm.tsx';
import { TaskRow } from '../modules/tasks/ui/TaskRow.tsx';
import { toggleTask } from '../modules/tasks/ui/toggleTask.ts';
import { useTasksData } from '../modules/tasks/ui/useTasksData.ts';
import { todayTasks } from '../modules/today/domain.ts';
import { useToday } from '../modules/today/ui/useToday.ts';

const timeText = (o: Occurrence, today: string): string => {
  if (o.allDay) return 'Dia inteiro';
  if (o.startDate < today) return 'Em andamento';
  return o.startDate === o.endDate ? `${o.startTime}–${o.endTime}` : `${o.startTime}`;
};

export function TodayPage() {
  const today = useToday();
  const inboxCount = useLiveQuery(async () => (await listInbox()).length, [], undefined);
  const occurrences = useOccurrences(today, today);
  const data = useTasksData();
  const [target, setTarget] = useState<EditorTarget | null>(null);
  const { overdue, dueToday } = useMemo(() => todayTasks(data?.items ?? [], today), [data, today]);
  const loading = occurrences === undefined || data === undefined;
  const events = occurrences ?? [];
  const nothing = !loading && events.length === 0 && overdue.length === 0 && dueToday.length === 0;

  return (
    <>
      <p className="text-ink-2">{greeting()}.</p>
      <h1 className="mt-1 text-4xl first-letter:uppercase md:text-5xl">
        <span className="hl">{formatToday()}</span>
      </h1>

      <section className="mt-10" aria-label="Anotar">
        <CaptureForm variant="line" />
      </section>

      {nothing && (
        <div className="mt-12">
          <EmptyState title="Dia livre">Nenhum evento nem tarefa com prazo para hoje. Aproveite, ou anote algo acima.</EmptyState>
        </div>
      )}

      {events.length > 0 && (
        <section className="mt-12" aria-labelledby="today-events">
          <h2 id="today-events" className="mb-2 flex items-baseline gap-2 text-xl">
            Agenda de hoje <span className="font-sans text-sm font-normal text-ink-3">{events.length}</span>
          </h2>
          <ul className="border-t border-line">
            {events.map((o) => (
              <li key={o.key} className="border-b border-line">
                <button type="button" onClick={() => setTarget({ kind: 'edit', occurrence: o })} className="flex min-h-14 w-full items-start gap-4 py-3 text-left hover:bg-sunk/60">
                  <span className="w-24 shrink-0 text-sm font-semibold text-ink-2">{timeText(o, today)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">
                      {o.title}
                      {o.recurring && <Repeat size={14} className="ml-1.5 inline text-ink-3" aria-label="Se repete" />}
                    </span>
                    {o.location && (
                      <span className="mt-0.5 flex items-center gap-1 text-sm text-ink-3">
                        <MapPin size={13} aria-hidden="true" />
                        {o.location}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {overdue.length > 0 && (
        <section className="mt-12" aria-labelledby="today-overdue">
          <h2 id="today-overdue" className="mb-2 flex items-baseline gap-2 text-xl text-bad">
            Atrasadas <span className="font-sans text-sm font-normal text-ink-3">{overdue.length}</span>
          </h2>
          <ul className="border-t border-line">
            {overdue.map((item) => (
              <TaskRow key={item.task.id} item={item} today={today} onToggle={(i) => void toggleTask(i.task)} />
            ))}
          </ul>
        </section>
      )}

      {dueToday.length > 0 && (
        <section className="mt-12" aria-labelledby="today-tasks">
          <h2 id="today-tasks" className="mb-2 flex items-baseline gap-2 text-xl">
            Tarefas de hoje <span className="font-sans text-sm font-normal text-ink-3">{dueToday.length}</span>
          </h2>
          <ul className="border-t border-line">
            {dueToday.map((item) => (
              <TaskRow key={item.task.id} item={item} today={today} onToggle={(i) => void toggleTask(i.task)} />
            ))}
          </ul>
        </section>
      )}

      <section className="mt-12" aria-labelledby="inbox-summary">
        <h2 id="inbox-summary" className="sr-only">
          Caixa de entrada
        </h2>
        {inboxCount === undefined ? null : inboxCount === 0 ? (
          <p className="text-ink-2">A caixa de entrada está vazia. O que você anotar acima cai lá para decidir depois.</p>
        ) : (
          <p className="text-lg">
            Você tem {inboxCount} {inboxCount === 1 ? 'item' : 'itens'} na caixa de entrada.{' '}
            <Link to="/inbox" className="font-semibold underline underline-offset-4 hover:text-ink-2">
              Abrir a caixa de entrada
            </Link>
          </p>
        )}
      </section>

      <EventEditor target={target} onClose={() => setTarget(null)} />
    </>
  );
}
