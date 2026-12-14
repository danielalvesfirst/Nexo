import { addDays, isDate } from '../../lib/dates.ts';
import { ValidationError } from '../../lib/errors.ts';
import { eventExceptionId } from '../../lib/ids.ts';
import { changedFields, createRecord, deleteRecord, updateRecord } from '../../lib/records.ts';
import type { RecordContext } from '../../lib/records.ts';
import type { SyncStore } from '../../services/sync/store.ts';
import type { SyncRecord } from '../../services/sync/types.ts';
import type { EventExceptionRecord, EventRecord } from '../../types/records.ts';
import type { TableName } from '../../types/tables.ts';
import { utcIsoToZoned, zonedToUtcIso } from '../../lib/zoned.ts';
import { expandEvents } from './domain.ts';
import type { Occurrence } from './domain.ts';
import { RuleError, occurrenceDates, parseRule, serializeRule } from './recurrence.ts';

/** O evento como o formulário o vê: datas e horas do dia do usuário, não instantes UTC. */
export interface EventForm {
  title: string;
  description: string | null;
  location: string | null;
  url: string | null;
  allDay: boolean;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  /** Regra de repetição (RRULE) ou null. */
  rule: string | null;
}
export type NewEvent = Partial<EventForm> & { title: string; startDate: string };
export type EventPatch = Partial<EventForm>;
export type OccurrencePatch = Partial<Pick<EventForm, 'title' | 'description' | 'location' | 'startDate' | 'endDate' | 'startTime' | 'endTime'>>;

type Write = { table: TableName; record: SyncRecord };
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);

function cleanTitle(raw: string): string {
  const title = raw.replace(/\s+/g, ' ').trim();
  if (!title) throw new ValidationError('Dê um título ao evento.');
  if (title.length > 500) throw new ValidationError('O título pode ter até 500 caracteres.');
  return title;
}
function cleanText(raw: string | null | undefined, max: number, what: string): string | null {
  const t = (raw ?? '').trim();
  if (t.length > max) throw new ValidationError(`${what} pode ter até ${max.toLocaleString('pt-BR')} caracteres.`);
  return t === '' ? null : t;
}
function cleanUrl(raw: string | null | undefined): string | null {
  const t = cleanText(raw, 2000, 'O link');
  if (t === null) return null;
  if (!/^https?:\/\/\S+$/i.test(t)) throw new ValidationError('O link precisa começar com http:// ou https://.');
  return t;
}
function cleanTime(raw: string | null | undefined, what: string): string {
  if (!raw || !TIME_RE.test(raw)) throw new ValidationError(`${what} inválido. Use o formato HH:mm.`);
  return raw;
}
const plusMinutes = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();

/** Do que o usuário preencheu para as colunas do evento. Todas as regras de entrada ficam aqui. */
function toColumns(form: EventForm): Pick<EventRecord, 'title' | 'description' | 'location' | 'url' | 'all_day' | 'starts_at' | 'ends_at' | 'start_date' | 'end_date' | 'recurrence_rule'> {
  const title = cleanTitle(form.title);
  const description = cleanText(form.description, 20_000, 'A descrição');
  const location = cleanText(form.location, 300, 'O local');
  const url = cleanUrl(form.url);
  if (!isDate(form.startDate)) throw new ValidationError('Data de início inválida.');
  const endDate = form.endDate || form.startDate;
  if (!isDate(endDate)) throw new ValidationError('Data de fim inválida.');
  if (endDate < form.startDate) throw new ValidationError('O fim não pode ser antes do início.');

  let rule: string | null = null;
  if (form.rule) {
    try {
      const parsed = parseRule(form.rule);
      if (parsed.until !== null && parsed.until < form.startDate) throw new ValidationError('A repetição termina antes do primeiro evento.');
      rule = serializeRule(parsed);
    } catch (e) {
      if (e instanceof RuleError) throw new ValidationError(e.message);
      throw e;
    }
  }

  if (form.allDay) {
    return { title, description, location, url, all_day: 1, starts_at: null, ends_at: null, start_date: form.startDate, end_date: endDate, recurrence_rule: rule };
  }
  const startTime = cleanTime(form.startTime, 'Horário de início');
  const startsAt = zonedToUtcIso(form.startDate, startTime);
  const endsAt = form.endTime ? zonedToUtcIso(endDate, cleanTime(form.endTime, 'Horário de fim')) : plusMinutes(startsAt, 60);
  if (endsAt <= startsAt) throw new ValidationError('O fim precisa ser depois do início.');
  return { title, description, location, url, all_day: 0, starts_at: startsAt, ends_at: endsAt, start_date: null, end_date: null, recurrence_rule: rule };
}

/** O contrário: das colunas do evento para o que o formulário mostra. */
export function eventToForm(e: EventRecord): EventForm {
  const base = { title: e.title, description: e.description, location: e.location, url: e.url, rule: e.recurrence_rule };
  if (e.all_day === 1) {
    return { ...base, allDay: true, startDate: e.start_date as string, endDate: e.end_date as string, startTime: null, endTime: null };
  }
  const s = utcIsoToZoned(e.starts_at as string);
  const f = utcIsoToZoned(e.ends_at as string);
  return { ...base, allDay: false, startDate: s.date, endDate: f.date, startTime: s.time, endTime: f.time };
}

export interface EventsServiceDeps {
  store: SyncStore;
  context: () => Promise<RecordContext>;
}

export function createEventsService({ store, context }: EventsServiceDeps) {
  const allEvents = async () => (await store.all('events')) as EventRecord[];
  const allExceptions = async () => (await store.all('event_exceptions')) as EventExceptionRecord[];

  async function getEvent(id: string): Promise<EventRecord> {
    const e = (await store.get('events', id)) as EventRecord | undefined;
    if (!e || e.deleted_at) throw new ValidationError('Esse evento não existe mais.');
    return e;
  }

  /** Confere que `originalStart` é mesmo uma ocorrência da série (e não um valor qualquer). */
  function assertOccurrence(event: EventRecord, originalStart: string): void {
    if (!event.recurrence_rule) throw new ValidationError('Esse evento não se repete.');
    const first = event.all_day === 1 ? (event.start_date as string) : utcIsoToZoned(event.starts_at as string).date;
    const date = event.all_day === 1 ? originalStart : isDate(originalStart.slice(0, 10)) ? utcIsoToZoned(originalStart).date : '';
    if (!isDate(date) || occurrenceDates(parseRule(event.recurrence_rule), first, date, date).length !== 1) {
      throw new ValidationError('Essa repetição não existe.');
    }
  }

  // ---------- leitura ----------
  async function occurrencesBetween(from: string, to: string): Promise<Occurrence[]> {
    return expandEvents(await allEvents(), await allExceptions(), from, to);
  }

  // ---------- evento ----------
  async function createEvent(input: NewEvent): Promise<EventRecord> {
    const ctx = await context();
    const columns = toColumns({
      description: null, location: null, url: null, allDay: false, endDate: input.startDate, startTime: null, endTime: null, rule: null,
      ...input,
    });
    const record = createRecord(ctx, { ...columns, category_id: null }) as EventRecord;
    await store.write([{ table: 'events', record }]);
    return record;
  }

  async function updateEvent(id: string, patch: EventPatch): Promise<EventRecord> {
    const ctx = await context();
    const current = await getEvent(id);
    const merged: EventForm = { ...eventToForm(current), ...patch };
    // virar evento de dia inteiro/com hora: o que não se aplica ao novo tipo é descartado
    if (patch.allDay === false && !merged.startTime) merged.startTime = '09:00';
    const changes = changedFields(current, toColumns(merged) as Partial<EventRecord>);
    if (Object.keys(changes).length === 0) return current;
    const next = updateRecord(ctx, current, changes);
    await store.write([{ table: 'events', record: next }]);
    return next;
  }

  /** Remove o evento e todas as exceções dele (exclusão lógica). */
  async function deleteEvent(id: string): Promise<void> {
    const ctx = await context();
    const current = await getEvent(id);
    const writes: Write[] = [{ table: 'events', record: deleteRecord(ctx, current) }];
    for (const x of live(await allExceptions()).filter((x) => x.event_id === id)) {
      writes.push({ table: 'event_exceptions', record: deleteRecord(ctx, x) });
    }
    await store.write(writes);
  }

  // ---------- uma ocorrência ----------
  /** Cria a exceção, ou reaproveita a de mesmo id (UUID v5): mexer duas vezes na mesma ocorrência não duplica. */
  async function saveException(event: EventRecord, originalStart: string, fields: Partial<EventExceptionRecord>): Promise<EventExceptionRecord> {
    const ctx = await context();
    const id = eventExceptionId(event.id, originalStart);
    const existing = (await store.get('event_exceptions', id)) as EventExceptionRecord | undefined;
    let record: EventExceptionRecord;
    if (existing) {
      record = updateRecord(ctx, existing, { deleted_at: null, ...fields });
    } else {
      record = {
        ...(createRecord(ctx, {
          event_id: event.id, original_start: originalStart, cancelled: 0,
          title: null, description: null, location: null, starts_at: null, ends_at: null, start_date: null, end_date: null,
          ...fields,
        }) as EventExceptionRecord),
        id,
      };
    }
    await store.write([{ table: 'event_exceptions', record }]);
    return record;
  }

  async function cancelOccurrence(eventId: string, originalStart: string): Promise<void> {
    const event = await getEvent(eventId);
    assertOccurrence(event, originalStart);
    await saveException(event, originalStart, { cancelled: 1 });
  }

  /** Muda só esta ocorrência. O que não for informado continua herdando do evento. */
  async function editOccurrence(eventId: string, originalStart: string, patch: OccurrencePatch): Promise<void> {
    const event = await getEvent(eventId);
    assertOccurrence(event, originalStart);
    const fields: Partial<EventExceptionRecord> = { cancelled: 0 };
    if (patch.title !== undefined) fields.title = cleanTitle(patch.title);
    if (patch.description !== undefined) fields.description = cleanText(patch.description, 20_000, 'A descrição');
    if (patch.location !== undefined) fields.location = cleanText(patch.location, 300, 'O local');

    const moves = patch.startDate !== undefined || patch.endDate !== undefined || patch.startTime !== undefined || patch.endTime !== undefined;
    if (moves) {
      const base = await findBase(event, originalStart);
      if (!base) throw new ValidationError('Essa repetição não existe.');
      const startDate = patch.startDate ?? base.startDate;
      const endDate = patch.endDate ?? (patch.startDate !== undefined ? patch.startDate : base.endDate);
      if (!isDate(startDate) || !isDate(endDate)) throw new ValidationError('Data inválida.');
      if (endDate < startDate) throw new ValidationError('O fim não pode ser antes do início.');
      if (event.all_day === 1) {
        fields.start_date = startDate;
        fields.end_date = endDate;
      } else {
        const startTime = cleanTime(patch.startTime ?? base.startTime, 'Horário de início');
        const endTime = cleanTime(patch.endTime ?? base.endTime, 'Horário de fim');
        const startsAt = zonedToUtcIso(startDate, startTime);
        const endsAt = zonedToUtcIso(endDate, endTime);
        if (endsAt <= startsAt) throw new ValidationError('O fim precisa ser depois do início.');
        fields.starts_at = startsAt;
        fields.ends_at = endsAt;
      }
    }
    await saveException(event, originalStart, fields);
  }

  /** Desfaz a mudança ou o cancelamento de uma ocorrência: ela volta a seguir o evento. */
  async function restoreOccurrence(eventId: string, originalStart: string): Promise<void> {
    const ctx = await context();
    const existing = (await store.get('event_exceptions', eventExceptionId(eventId, originalStart))) as EventExceptionRecord | undefined;
    if (!existing || existing.deleted_at) return;
    await store.write([{ table: 'event_exceptions', record: deleteRecord(ctx, existing) }]);
  }

  /** "Esta e as próximas": a série termina no dia anterior. Se era a primeira, o evento inteiro é removido. */
  async function endSeriesFrom(eventId: string, originalStart: string): Promise<void> {
    const ctx = await context();
    const event = await getEvent(eventId);
    assertOccurrence(event, originalStart);
    const first = event.all_day === 1 ? (event.start_date as string) : utcIsoToZoned(event.starts_at as string).date;
    const day = event.all_day === 1 ? originalStart : utcIsoToZoned(originalStart).date;
    if (day <= first) return deleteEvent(eventId);
    const rule = parseRule(event.recurrence_rule as string);
    const next = updateRecord(ctx, event, { recurrence_rule: serializeRule({ ...rule, count: null, until: addDays(day, -1) }) });
    await store.write([{ table: 'events', record: next }]);
  }

  /** A ocorrência como está hoje (com a mudança anterior, se houver); cancelada volta a valer como a da série. */
  async function findBase(event: EventRecord, originalStart: string): Promise<Occurrence | null> {
    const day = event.all_day === 1 ? originalStart : utcIsoToZoned(originalStart).date;
    const mine = live(await allExceptions()).filter((x) => x.event_id === event.id && x.cancelled === 0);
    const pick = (list: EventExceptionRecord[]) => expandEvents([event], list, addDays(day, -400), addDays(day, 400)).find((o) => o.originalStart === originalStart);
    return pick(mine) ?? pick([]) ?? null;
  }

  return { occurrencesBetween, createEvent, updateEvent, deleteEvent, getEvent, cancelOccurrence, editOccurrence, restoreOccurrence, endSeriesFrom };
}

export type EventsService = ReturnType<typeof createEventsService>;
