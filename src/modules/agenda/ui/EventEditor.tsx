import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, inputClass } from '../../../components/ui.tsx';
import { errorMessage } from '../../../lib/errors.ts';
import { showToast } from '../../../lib/toast.ts';
import { reminders } from '../../reminders/service.ts';
import { RemindersField } from '../../reminders/ui/RemindersField.tsx';
import type { Occurrence } from '../domain.ts';
import { eventToForm } from '../event-service.ts';
import type { EventForm } from '../event-service.ts';
import { RuleError, parseRule, serializeRule } from '../recurrence.ts';
import type { Freq } from '../recurrence.ts';
import { agenda } from '../service.ts';

/** O que a janela está fazendo: evento novo (num dia), ou uma ocorrência existente. */
export type EditorTarget = { kind: 'new'; date: string } | { kind: 'edit'; occurrence: Occurrence };

const DAYS: [number, string][] = [[1, 'seg'], [2, 'ter'], [3, 'qua'], [4, 'qui'], [5, 'sex'], [6, 'sáb'], [0, 'dom']];
const FREQ_LABEL: [Freq | '', string][] = [['', 'Não repete'], ['DAILY', 'Todo dia'], ['WEEKLY', 'Toda semana'], ['MONTHLY', 'Todo mês'], ['YEARLY', 'Todo ano']];
const label = 'mb-1 block text-sm font-semibold text-ink-2';

interface Draft extends Omit<EventForm, 'rule'> {
  freq: Freq | '';
  interval: number;
  byDay: number[];
  until: string;
}

function toDraft(form: EventForm): Draft {
  const { rule, ...rest } = form;
  if (!rule) return { ...rest, freq: '', interval: 1, byDay: [], until: '' };
  const r = parseRule(rule);
  return { ...rest, freq: r.freq, interval: r.interval, byDay: r.byDay, until: r.until ?? '' };
}

function ruleOf(d: Draft): string | null {
  if (!d.freq) return null;
  return serializeRule({ freq: d.freq, interval: d.interval, byDay: d.freq === 'WEEKLY' ? d.byDay : [], byMonthDay: null, count: null, until: d.until || null });
}

const blank = (date: string): Draft => ({
  title: '', description: null, location: null, url: null, allDay: false, startDate: date, endDate: date,
  startTime: '09:00', endTime: '10:00', freq: '', interval: 1, byDay: [], until: '',
});

type Scope = 'one' | 'all';

/** Janela de criar/editar evento. Em evento que se repete, pergunta se vale só para esta ocorrência ou para todas. */
export function EventEditor({ target, onClose }: { target: EditorTarget | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Draft>(blank('2026-01-01'));
  const [scope, setScope] = useState<Scope>('all');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offsets, setOffsets] = useState<number[]>([]);
  const occurrence = target?.kind === 'edit' ? target.occurrence : null;
  const recurring = occurrence?.recurring === true;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!target) {
      if (dialog.open) dialog.close();
      return;
    }
    setError(null);
    setOffsets([]);
    setScope(recurring ? 'one' : 'all');
    if (target.kind === 'new') setDraft(blank(target.date));
    else {
      void agenda.getEvent(target.occurrence.eventId).then((e) => {
        const form = eventToForm(e);
        // "só esta": mostra a ocorrência como ela está; "todos": o evento
        setDraft({
          ...toDraft(form),
          title: target.occurrence.title,
          description: target.occurrence.description,
          location: target.occurrence.location,
          startDate: target.occurrence.startDate,
          endDate: target.occurrence.endDate,
          startTime: target.occurrence.startTime,
          endTime: target.occurrence.endTime,
        });
      }).catch((e) => setError(errorMessage(e)));
    }
    if (!dialog.open) dialog.showModal();
  }, [target, recurring]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (target?.kind === 'new') {
        const created = await agenda.createEvent({ ...draft, rule: ruleOf(draft) });
        for (const offset of offsets) {
          try {
            await reminders.add('event', created.id, offset);
          } catch (e) {
            showToast(`Evento salvo, mas um aviso não foi criado: ${errorMessage(e)}`);
          }
        }
      } else if (occurrence && recurring && scope === 'one') {
        await agenda.editOccurrence(occurrence.eventId, occurrence.originalStart, {
          title: draft.title, description: draft.description, location: draft.location,
          startDate: draft.startDate, endDate: draft.endDate,
          ...(draft.allDay ? {} : { startTime: draft.startTime ?? undefined, endTime: draft.endTime ?? undefined }),
        });
      } else if (occurrence) {
        const base = eventToForm(await agenda.getEvent(occurrence.eventId));
        // "todos": datas só mudam se o usuário mexeu nelas; senão a série mantém o início original
        const moved = draft.startDate !== occurrence.startDate;
        await agenda.updateEvent(occurrence.eventId, {
          ...draft,
          rule: ruleOf(draft),
          startDate: recurring && !moved ? base.startDate : draft.startDate,
          endDate: recurring && !moved ? base.endDate : draft.endDate,
        });
      }
      onClose();
    } catch (e) {
      setError(e instanceof RuleError ? e.message : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(how: 'one' | 'following' | 'all') {
    if (!occurrence) return;
    setBusy(true);
    try {
      if (how === 'one') await agenda.cancelOccurrence(occurrence.eventId, occurrence.originalStart);
      else if (how === 'following') await agenda.endSeriesFrom(occurrence.eventId, occurrence.originalStart);
      else await agenda.deleteEvent(occurrence.eventId);
      showToast('Evento removido.');
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-labelledby="event-title"
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-xl bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/45 max-md:mx-0 max-md:mb-0 max-md:mt-auto max-md:max-h-[92dvh] max-md:w-full max-md:max-w-none max-md:rounded-b-none"
    >
      {target && (
        <form onSubmit={save} className="nexo-rise max-h-[88dvh] overflow-y-auto p-5 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <h2 id="event-title" className="mb-4 text-xl">{occurrence ? 'Evento' : 'Novo evento'}</h2>

          {recurring && (
            <fieldset className="mb-4">
              <legend className={label}>Aplicar a</legend>
              <div className="flex gap-2">
                {([['one', 'Só esta data'], ['all', 'Todas as datas']] as [Scope, string][]).map(([k, text]) => (
                  <label key={k} className={`flex min-h-11 flex-1 items-center justify-center rounded-md border px-3 text-sm font-semibold ${scope === k ? 'border-ink bg-mark text-mark-ink' : 'border-line-strong text-ink-2'}`}>
                    <input type="radio" name="scope" className="sr-only" checked={scope === k} onChange={() => setScope(k)} />
                    {text}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <label className={label} htmlFor="ev-title">Título</label>
          <input id="ev-title" className={inputClass} value={draft.title} onChange={(e) => set('title', e.target.value)} autoFocus maxLength={500} />

          <label className="mt-4 flex min-h-11 items-center gap-2.5 text-[15px] font-semibold">
            <input type="checkbox" className="size-5" checked={draft.allDay} onChange={(e) => set('allDay', e.target.checked)} />
            Dia inteiro
          </label>

          <div className="mt-2 grid grid-cols-2 gap-3">
            <div>
              <label className={label} htmlFor="ev-sd">Início</label>
              <input id="ev-sd" type="date" className={inputClass} value={draft.startDate} onChange={(e) => set('startDate', e.target.value)} />
            </div>
            {!draft.allDay && (
              <div>
                <label className={label} htmlFor="ev-st">Hora</label>
                <input id="ev-st" type="time" className={inputClass} value={draft.startTime ?? ''} onChange={(e) => set('startTime', e.target.value)} />
              </div>
            )}
            <div>
              <label className={label} htmlFor="ev-ed">Fim</label>
              <input id="ev-ed" type="date" className={inputClass} value={draft.endDate} min={draft.startDate} onChange={(e) => set('endDate', e.target.value)} />
            </div>
            {!draft.allDay && (
              <div>
                <label className={label} htmlFor="ev-et">Hora</label>
                <input id="ev-et" type="time" className={inputClass} value={draft.endTime ?? ''} onChange={(e) => set('endTime', e.target.value)} />
              </div>
            )}
          </div>

          {!(recurring && scope === 'one') && (
            <div className="mt-4">
              <label className={label} htmlFor="ev-freq">Repetição</label>
              <div className="flex flex-wrap items-center gap-2">
                <select id="ev-freq" className={`${inputClass} w-auto`} value={draft.freq} onChange={(e) => set('freq', e.target.value as Freq | '')}>
                  {FREQ_LABEL.map(([k, text]) => <option key={k} value={k}>{text}</option>)}
                </select>
                {draft.freq && (
                  <label className="flex items-center gap-2 text-sm text-ink-2">
                    a cada
                    <input type="number" min={1} max={99} className={`${inputClass} w-20`} value={draft.interval} onChange={(e) => set('interval', Math.max(1, Number(e.target.value) || 1))} aria-label="Intervalo da repetição" />
                  </label>
                )}
              </div>
              {draft.freq === 'WEEKLY' && (
                <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Dias da semana">
                  {DAYS.map(([n, text]) => {
                    const on = draft.byDay.includes(n);
                    return (
                      <button key={n} type="button" aria-pressed={on} onClick={() => set('byDay', on ? draft.byDay.filter((d) => d !== n) : [...draft.byDay, n].sort())}
                        className={`min-h-11 min-w-11 rounded-md border px-2 text-sm font-semibold ${on ? 'border-ink bg-mark text-mark-ink' : 'border-line-strong text-ink-2'}`}>
                        {text}
                      </button>
                    );
                  })}
                </div>
              )}
              {draft.freq && (
                <div className="mt-3">
                  <label className={label} htmlFor="ev-until">Repetir até (opcional)</label>
                  <input id="ev-until" type="date" className={`${inputClass} w-auto`} value={draft.until} min={draft.startDate} onChange={(e) => set('until', e.target.value)} />
                </div>
              )}
            </div>
          )}

          <label className={`${label} mt-4`} htmlFor="ev-loc">Local</label>
          <input id="ev-loc" className={inputClass} value={draft.location ?? ''} onChange={(e) => set('location', e.target.value)} maxLength={300} />
          {!(recurring && scope === 'one') && (
            <>
              <label className={`${label} mt-4`} htmlFor="ev-url">Link</label>
              <input id="ev-url" type="url" inputMode="url" className={inputClass} placeholder="https://" value={draft.url ?? ''} onChange={(e) => set('url', e.target.value)} />
            </>
          )}
          <label className={`${label} mt-4`} htmlFor="ev-desc">Descrição</label>
          <textarea id="ev-desc" rows={3} className={inputClass} value={draft.description ?? ''} onChange={(e) => set('description', e.target.value)} />

          <div className="mt-4">
            <RemindersField targetType="event" targetId={occurrence ? occurrence.eventId : null} draft={offsets} onDraftChange={setOffsets} />
          </div>

          {error && <p role="alert" className="mt-4 text-sm font-semibold text-bad">{error}</p>}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy}>Salvar</Button>
            <Button variant="quiet" onClick={onClose}>Cancelar</Button>
            {occurrence && !recurring && <Button variant="danger" className="ml-auto" disabled={busy} onClick={() => void remove('all')}>Excluir</Button>}
          </div>
          {occurrence && recurring && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              <span className="text-sm text-ink-2">Excluir:</span>
              <Button variant="danger" disabled={busy} onClick={() => void remove('one')}>Só esta</Button>
              <Button variant="danger" disabled={busy} onClick={() => void remove('following')}>Esta e as próximas</Button>
              <Button variant="danger" disabled={busy} onClick={() => void remove('all')}>Todas</Button>
            </div>
          )}
        </form>
      )}
    </dialog>
  );
}
