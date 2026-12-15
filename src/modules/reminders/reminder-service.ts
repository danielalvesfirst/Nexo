import { ValidationError } from '../../lib/errors.ts';
import { reminderId } from '../../lib/ids.ts';
import { changedFields, createRecord, deleteRecord, updateRecord } from '../../lib/records.ts';
import type { RecordContext } from '../../lib/records.ts';
import { dateInZone } from '../../lib/time.ts';
import type { SyncStore } from '../../services/sync/store.ts';
import type { EventExceptionRecord, EventRecord, ReminderRecord, ReminderTarget, TaskRecord } from '../../types/records.ts';
import { GRACE_MS, MAX_OFFSET, eventRemind, occurrenceInstant, taskInstant, taskRemindAt, whenText } from './domain.ts';

const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);
const isOpenTask = (t: TaskRecord) => t.status === 'todo' || t.status === 'in_progress';

/** Um aviso que chegou a hora de mostrar. */
export interface DueReminder {
  id: string;
  targetType: ReminderTarget;
  targetId: string;
  title: string;
  body: string;
}

export interface RemindersServiceDeps {
  store: SyncStore;
  context: () => Promise<RecordContext>;
}

export function createRemindersService({ store, context }: RemindersServiceDeps) {
  const allReminders = async () => live((await store.all('reminders')) as ReminderRecord[]);
  const exceptions = async () => (await store.all('event_exceptions')) as EventExceptionRecord[];

  async function getTask(id: string): Promise<TaskRecord | null> {
    const t = (await store.get('tasks', id)) as TaskRecord | undefined;
    return t && !t.deleted_at ? t : null;
  }
  async function getEvent(id: string): Promise<EventRecord | null> {
    const e = (await store.get('events', id)) as EventRecord | undefined;
    return e && !e.deleted_at ? e : null;
  }

  /** O disparo que o aviso deve ter agora, olhando o alvo. Null = o alvo não dá data (o aviso fica parado). */
  async function expected(
    r: Pick<ReminderRecord, 'target_type' | 'target_id' | 'offset_minutes' | 'remind_at' | 'notified_at'>,
    nowMs: number,
    opts: { exceptions?: EventExceptionRecord[]; floorMs?: number } = {},
  ): Promise<{ remindAt: string; title: string; body: string } | null> {
    const today = dateInZone(new Date(nowMs));
    if (r.target_type === 'task') {
      const t = await getTask(r.target_id);
      if (!t || !isOpenTask(t)) return null;
      const at = taskRemindAt(t, r.offset_minutes);
      if (!at) return null;
      const instant = taskInstant(t);
      return { remindAt: at, title: t.title, body: `Tarefa · ${whenText(instant, !t.planned_start, today)}` };
    }
    const e = await getEvent(r.target_id);
    if (!e) return null;
    // já avisado: procura a próxima ocorrência; ainda não: a que está na janela de tolerância
    const floor = opts.floorMs ?? (r.notified_at ? Date.parse(r.remind_at) + 1 : nowMs - GRACE_MS);
    const next = eventRemind(e, opts.exceptions ?? (await exceptions()), r.offset_minutes, floor);
    if (!next) return null;
    const o = next.occurrence;
    const place = o.location ? ` · ${o.location}` : '';
    return { remindAt: next.remindAt, title: o.title, body: `Evento · ${whenText(occurrenceInstant(o), o.allDay, today)}${place}` };
  }

  // ---------- criar e tirar ----------
  async function list(targetType: ReminderTarget, targetId: string): Promise<ReminderRecord[]> {
    return (await allReminders()).filter((r) => r.target_type === targetType && r.target_id === targetId).sort((a, b) => a.offset_minutes - b.offset_minutes);
  }

  async function add(targetType: ReminderTarget, targetId: string, offsetMinutes: number): Promise<ReminderRecord> {
    if (!Number.isInteger(offsetMinutes) || offsetMinutes < 0 || offsetMinutes > MAX_OFFSET) {
      throw new ValidationError('A antecedência do aviso deve ficar entre 0 minutos e 4 semanas.');
    }
    const ctx = await context();
    const nowMs = Date.parse(ctx.now());
    if (targetType === 'task') {
      const t = await getTask(targetId);
      if (!t) throw new ValidationError('Essa tarefa não existe mais.');
      if (!isOpenTask(t)) throw new ValidationError('Tarefa concluída não precisa de aviso.');
      if (!taskInstant(t)) throw new ValidationError('Dê um prazo à tarefa para ela poder avisar.');
    } else if (!(await getEvent(targetId))) {
      throw new ValidationError('Esse evento não existe mais.');
    }
    const probe = { target_type: targetType, target_id: targetId, offset_minutes: offsetMinutes, remind_at: ctx.now(), notified_at: null };
    const want = await expected(probe, nowMs, { floorMs: nowMs });
    if (!want) throw new ValidationError('Não há uma próxima data para avisar.');
    if (Date.parse(want.remindAt) < nowMs) throw new ValidationError('Esse aviso cairia no passado. Escolha uma antecedência menor.');

    const id = reminderId(targetType, targetId, offsetMinutes);
    const existing = (await store.get('reminders', id)) as ReminderRecord | undefined;
    if (existing && !existing.deleted_at) return existing;
    const fields = { remind_at: want.remindAt, notified_at: null };
    const record = existing
      ? updateRecord(ctx, existing, { ...fields, deleted_at: null })
      : ({ ...createRecord(ctx, { target_type: targetType, target_id: targetId, offset_minutes: offsetMinutes, ...fields }), id } as ReminderRecord);
    await store.write([{ table: 'reminders', record }]);
    return record;
  }

  async function remove(id: string): Promise<void> {
    const r = (await store.get('reminders', id)) as ReminderRecord | undefined;
    if (r && !r.deleted_at) await store.write([{ table: 'reminders', record: deleteRecord(await context(), r) }]);
  }

  // ---------- manter em dia ----------
  /**
   * Acerta o disparo de cada aviso com o estado atual do alvo (o prazo mudou, o evento foi movido, a ocorrência já
   * foi avisada e a próxima é outra...). Também descarta em silêncio o que ficou velho demais. Só grava o que mudou.
   * Roda em qualquer aparelho, inclusive depois de chegar uma mudança do servidor: o resultado é o mesmo em todos.
   */
  async function reconcile(): Promise<void> {
    const ctx = await context();
    const nowIso = ctx.now();
    const nowMs = Date.parse(nowIso);
    const cache = { exceptions: await exceptions() };
    const writes: { table: 'reminders'; record: ReminderRecord }[] = [];
    for (const r of await allReminders()) {
      const want = await expected(r, nowMs, cache);
      if (!want) continue;
      const changes: Partial<ReminderRecord> = {};
      if (want.remindAt !== r.remind_at) {
        changes.remind_at = want.remindAt;
        changes.notified_at = null; // outro horário (ou outra data da série): vale avisar de novo
      }
      const notified = 'notified_at' in changes ? changes.notified_at : r.notified_at;
      if (notified === null && Date.parse(want.remindAt) < nowMs - GRACE_MS) changes.notified_at = nowIso;
      const effective = changedFields(r, changes);
      if (Object.keys(effective).length > 0) writes.push({ table: 'reminders', record: updateRecord(ctx, r, effective) });
    }
    if (writes.length > 0) await store.write(writes);
  }

  /** Os avisos cuja hora chegou. Marca como avisados antes de devolver: chamar de novo não repete. */
  async function takeDue(): Promise<DueReminder[]> {
    await reconcile();
    const ctx = await context();
    const nowIso = ctx.now();
    const nowMs = Date.parse(nowIso);
    const out: DueReminder[] = [];
    const writes: { table: 'reminders'; record: ReminderRecord }[] = [];
    for (const r of await allReminders()) {
      if (r.notified_at !== null || Date.parse(r.remind_at) > nowMs) continue;
      const want = await expected(r, nowMs);
      if (!want || want.remindAt !== r.remind_at) continue;
      out.push({ id: r.id, targetType: r.target_type, targetId: r.target_id, title: want.title, body: want.body });
      writes.push({ table: 'reminders', record: updateRecord(ctx, r, { notified_at: nowIso }) });
    }
    if (writes.length > 0) await store.write(writes);
    return out;
  }

  return { list, add, remove, reconcile, takeDue };
}

export type RemindersService = ReturnType<typeof createRemindersService>;
