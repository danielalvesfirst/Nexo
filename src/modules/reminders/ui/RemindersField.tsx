import { useLiveQuery } from 'dexie-react-hooks';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../../components/ui.tsx';
import { db } from '../../../lib/app.ts';
import { errorMessage } from '../../../lib/errors.ts';
import { showToast } from '../../../lib/toast.ts';
import type { ReminderRecord, ReminderTarget } from '../../../types/records.ts';
import { OFFSET_OPTIONS, offsetLabel } from '../domain.ts';
import { reminders } from '../service.ts';
import { NoticePermission } from './NoticePermission.tsx';

const selectClass = 'block min-h-11 rounded-md border border-line-strong bg-surface px-3 text-[15px] text-ink';

/**
 * Avisos de uma tarefa ou de um evento: lista o que já existe e deixa acrescentar ou tirar.
 * Com `targetId` nulo (evento ainda não salvo) trabalha sobre uma lista de rascunho, entregue por `onDraftChange`.
 */
export function RemindersField({
  targetType, targetId, disabledReason, draft, onDraftChange,
}: {
  targetType: ReminderTarget;
  targetId: string | null;
  /** Por que ainda não dá para avisar (ex.: tarefa sem prazo). */
  disabledReason?: string | null;
  draft?: number[];
  onDraftChange?: (offsets: number[]) => void;
}) {
  const saved = useLiveQuery(
    async () =>
      targetId
        ? ((await db.table('reminders').where('[target_type+target_id]').equals([targetType, targetId]).toArray()) as ReminderRecord[])
            .filter((r) => !r.deleted_at)
            .sort((a, b) => a.offset_minutes - b.offset_minutes)
        : [],
    [targetType, targetId],
    [] as ReminderRecord[],
  );
  const [offset, setOffset] = useState<number>(OFFSET_OPTIONS[3]);

  const current: { key: string; offset: number; onRemove: () => void }[] = targetId
    ? saved.map((r) => ({ key: r.id, offset: r.offset_minutes, onRemove: () => void attempt(() => reminders.remove(r.id)) }))
    : (draft ?? []).map((o) => ({ key: String(o), offset: o, onRemove: () => onDraftChange?.((draft ?? []).filter((x) => x !== o)) }));
  const taken = new Set(current.map((c) => c.offset));
  const options = OFFSET_OPTIONS.filter((o) => !taken.has(o));
  const chosen = options.includes(offset as (typeof OFFSET_OPTIONS)[number]) ? offset : (options[0] ?? 0);

  async function attempt(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (error) {
      showToast(errorMessage(error));
    }
  }
  function add() {
    if (targetId) void attempt(() => reminders.add(targetType, targetId, chosen));
    else onDraftChange?.([...(draft ?? []), chosen].sort((a, b) => a - b));
  }

  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold">Avisos</p>
      {current.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {current.map((c) => (
            <li key={c.key} className="inline-flex items-center rounded-full border border-line-strong pl-3 text-sm font-semibold">
              {offsetLabel(c.offset)}
              <button type="button" aria-label={`Tirar o aviso: ${offsetLabel(c.offset)}`} onClick={c.onRemove} className="grid size-9 place-items-center text-ink-3 hover:text-bad">
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {disabledReason ? (
        <p className="text-sm text-ink-3">{disabledReason}</p>
      ) : options.length > 0 ? (
        <div className="flex gap-2">
          <select aria-label="Quando avisar" className={selectClass} value={chosen} onChange={(e) => setOffset(Number(e.target.value))}>
            {options.map((o) => (
              <option key={o} value={o}>
                {offsetLabel(o)}
              </option>
            ))}
          </select>
          <Button type="button" variant="outline" onClick={add}>
            Adicionar aviso
          </Button>
        </div>
      ) : null}
      {targetType === 'task' && !disabledReason && <p className="mt-2 text-sm text-ink-3">Sem horário planejado, a tarefa avisa às 9h do dia do prazo.</p>}
      {current.length > 0 && (
        <div className="mt-2">
          <NoticePermission compact />
        </div>
      )}
    </div>
  );
}
