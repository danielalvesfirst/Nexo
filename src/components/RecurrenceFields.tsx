import { RuleError, parseRule, serializeRule } from '../modules/agenda/recurrence.ts';
import type { Freq } from '../modules/agenda/recurrence.ts';
import { inputClass } from './ui.tsx';

const DAYS: [number, string][] = [[1, 'seg'], [2, 'ter'], [3, 'qua'], [4, 'qui'], [5, 'sex'], [6, 'sáb'], [0, 'dom']];
const FREQ_LABEL: [Freq | '', string][] = [['', 'Não repete'], ['DAILY', 'Todo dia'], ['WEEKLY', 'Toda semana'], ['MONTHLY', 'Todo mês'], ['YEARLY', 'Todo ano']];
const label = 'mb-1 block text-sm font-semibold text-ink-2';

interface Parts {
  freq: Freq | '';
  interval: number;
  byDay: number[];
  until: string;
}

function toParts(rule: string | null): Parts {
  if (!rule) return { freq: '', interval: 1, byDay: [], until: '' };
  try {
    const r = parseRule(rule);
    return { freq: r.freq, interval: r.interval, byDay: r.byDay, until: r.until ?? '' };
  } catch (e) {
    if (e instanceof RuleError) return { freq: '', interval: 1, byDay: [], until: '' };
    throw e;
  }
}

function toRule(p: Parts): string | null {
  if (!p.freq) return null;
  return serializeRule({ freq: p.freq, interval: p.interval, byDay: p.freq === 'WEEKLY' ? p.byDay : [], byMonthDay: null, count: null, until: p.until || null });
}

/** Escolha de repetição (diária, semanal com dias, mensal, anual, intervalo e data final) que entrega a regra pronta. */
export function RecurrenceFields({ rule, onChange, disabledReason, idPrefix }: { rule: string | null; onChange: (rule: string | null) => void; disabledReason?: string | null; idPrefix: string }) {
  const parts = toParts(rule);
  const set = (patch: Partial<Parts>) => onChange(toRule({ ...parts, ...patch }));
  return (
    <div>
      <label className={label} htmlFor={`${idPrefix}-freq`}>Repetição</label>
      <div className="flex flex-wrap items-center gap-2">
        <select id={`${idPrefix}-freq`} className={`${inputClass} w-auto`} value={parts.freq} disabled={!!disabledReason && !parts.freq} onChange={(e) => set({ freq: e.target.value as Freq | '' })}>
          {FREQ_LABEL.map(([k, text]) => <option key={k} value={k}>{text}</option>)}
        </select>
        {parts.freq && (
          <label className="flex items-center gap-2 text-sm text-ink-2">
            a cada
            <input type="number" min={1} max={99} className={`${inputClass} w-20`} value={parts.interval} onChange={(e) => set({ interval: Math.max(1, Number(e.target.value) || 1) })} aria-label="Intervalo da repetição" />
          </label>
        )}
      </div>
      {disabledReason && <p className="mt-1.5 text-sm text-ink-3">{disabledReason}</p>}
      {parts.freq === 'WEEKLY' && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Dias da semana">
          {DAYS.map(([n, text]) => {
            const on = parts.byDay.includes(n);
            return (
              <button key={n} type="button" aria-pressed={on} onClick={() => set({ byDay: on ? parts.byDay.filter((d) => d !== n) : [...parts.byDay, n].sort() })}
                className={`min-h-11 min-w-11 rounded-md border px-2 text-sm font-semibold ${on ? 'border-ink bg-mark text-mark-ink' : 'border-line-strong text-ink-2'}`}>
                {text}
              </button>
            );
          })}
        </div>
      )}
      {parts.freq && (
        <div className="mt-3">
          <label className={label} htmlFor={`${idPrefix}-until`}>Repetir até (opcional)</label>
          <input id={`${idPrefix}-until`} type="date" className={`${inputClass} w-auto`} value={parts.until} onChange={(e) => set({ until: e.target.value })} />
        </div>
      )}
    </div>
  );
}
