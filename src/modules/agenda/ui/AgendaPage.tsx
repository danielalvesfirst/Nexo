import { ChevronLeft, ChevronRight, MapPin, Plus, Repeat } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button, EmptyState } from '../../../components/ui.tsx';
import { addDays, addMonths, formatShortDate, weekdayOf } from '../../../lib/dates.ts';
import { dateInZone } from '../../../lib/time.ts';
import { groupByDay } from '../domain.ts';
import type { Occurrence } from '../domain.ts';
import { EventEditor } from './EventEditor.tsx';
import type { EditorTarget } from './EventEditor.tsx';
import { useOccurrences } from './useAgendaData.ts';

const HEAD = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const monthTitle = (d: string) => {
  const text = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d.slice(0, 7)}-15T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const dayTitle = (d: string, today: string) => (d === today ? 'Hoje' : formatShortDate(d, today));

/** Segunda-feira da primeira semana e domingo da última semana que o mês ocupa. */
function gridRange(month: string): { from: string; to: string } {
  const first = `${month.slice(0, 7)}-01`;
  const last = addDays(addMonths(first, 1), -1);
  return { from: addDays(first, -((weekdayOf(first) + 6) % 7)), to: addDays(last, (7 - weekdayOf(last)) % 7) };
}

const timeText = (o: Occurrence) => (o.allDay ? 'Dia inteiro' : o.startDate === o.endDate ? `${o.startTime}–${o.endTime}` : `${o.startTime}`);

export function AgendaPage() {
  const today = dateInZone();
  const [month, setMonth] = useState(`${today.slice(0, 7)}-01`);
  const [selected, setSelected] = useState(today);
  const [target, setTarget] = useState<EditorTarget | null>(null);
  const { from, to } = useMemo(() => gridRange(month), [month]);
  const occurrences = useOccurrences(from, to);
  const days = useMemo(() => groupByDay(occurrences ?? [], from, to), [occurrences, from, to]);
  const cells = useMemo(() => [...days.keys()], [days]);
  const list = days.get(selected) ?? [];

  const go = (delta: number) => {
    const next = addMonths(month, delta);
    setMonth(next);
    setSelected(next.slice(0, 7) === today.slice(0, 7) ? today : next);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl">Agenda</h1>
        <Button onClick={() => setTarget({ kind: 'new', date: selected })}>
          <Plus size={18} aria-hidden="true" /> Novo evento
        </Button>
      </div>

      <div className="mt-6 flex items-center justify-between">
        <h2 className="text-xl" aria-live="polite">{monthTitle(month)}</h2>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => go(-1)} aria-label="Mês anterior" className="grid size-11 place-items-center rounded-md text-ink-2 hover:bg-sunk"><ChevronLeft size={20} aria-hidden="true" /></button>
          <Button variant="quiet" onClick={() => { setMonth(`${today.slice(0, 7)}-01`); setSelected(today); }}>Hoje</Button>
          <button type="button" onClick={() => go(1)} aria-label="Próximo mês" className="grid size-11 place-items-center rounded-md text-ink-2 hover:bg-sunk"><ChevronRight size={20} aria-hidden="true" /></button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-7 border-l border-t border-line text-center" role="grid" aria-label={monthTitle(month)}>
        {HEAD.map((h) => <div key={h} role="columnheader" className="border-b border-r border-line py-1.5 text-xs font-semibold uppercase text-ink-3">{h}</div>)}
        {cells.map((d) => {
          const inMonth = d.slice(0, 7) === month.slice(0, 7);
          const items = days.get(d) ?? [];
          const isSel = d === selected;
          return (
            <button
              key={d}
              type="button"
              role="gridcell"
              aria-selected={isSel}
              aria-label={`${Number(d.slice(8))} de ${monthTitle(d).toLowerCase()}${items.length ? `, ${items.length} evento${items.length > 1 ? 's' : ''}` : ''}`}
              onClick={() => setSelected(d)}
              className={`flex min-h-14 flex-col items-center gap-1 border-b border-r border-line py-1.5 text-sm md:min-h-20 ${inMonth ? '' : 'text-ink-3'} ${isSel ? 'bg-mark text-mark-ink' : 'hover:bg-sunk'}`}
            >
              <span className={`grid size-7 place-items-center rounded-full font-semibold ${d === today && !isSel ? 'bg-accent text-accent-ink' : ''}`}>{Number(d.slice(8))}</span>
              {items.length > 0 && (
                <span className="flex gap-0.5" aria-hidden="true">
                  {items.slice(0, 3).map((o) => <span key={o.key} className="size-1.5 rounded-full bg-current opacity-70" />)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <section className="mt-8" aria-label={`Eventos de ${dayTitle(selected, today)}`}>
        <h2 className="mb-2 text-xl">{dayTitle(selected, today)}</h2>
        {occurrences === undefined ? null : list.length === 0 ? (
          <EmptyState title="Nada marcado neste dia">Toque em “Novo evento” para marcar algo.</EmptyState>
        ) : (
          <ul className="border-t border-line">
            {list.map((o) => (
              <li key={o.key} className="border-b border-line">
                <button type="button" onClick={() => setTarget({ kind: 'edit', occurrence: o })} className="flex min-h-14 w-full items-start gap-4 py-3 text-left hover:bg-sunk/60">
                  <span className="w-24 shrink-0 text-sm font-semibold text-ink-2">{timeText(o)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{o.title}{o.recurring && <Repeat size={14} className="ml-1.5 inline text-ink-3" aria-label="Se repete" />}</span>
                    {o.location && <span className="mt-0.5 flex items-center gap-1 text-sm text-ink-3"><MapPin size={13} aria-hidden="true" />{o.location}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <EventEditor target={target} onClose={() => setTarget(null)} />
    </>
  );
}
