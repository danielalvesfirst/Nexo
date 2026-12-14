import { addDays, diffDays } from '../../lib/dates.ts';
import { utcIsoToZoned, zonedToUtcIso } from '../../lib/zoned.ts';
import type { EventExceptionRecord, EventRecord } from '../../types/records.ts';
import { occurrenceDates, parseRule } from './recurrence.ts';

/** Uma aparição de um evento na agenda (única, ou uma repetição já com as exceções aplicadas). */
export interface Occurrence {
  /** `${evento}@${início original}`: identifica a ocorrência mesmo depois de movida. */
  key: string;
  eventId: string;
  /** Início original (UTC com hora, ou data): é a chave da exceção. */
  originalStart: string;
  title: string;
  description: string | null;
  location: string | null;
  url: string | null;
  categoryId: string | null;
  allDay: boolean;
  /** Dia em que começa e dia em que termina (inclusive), no fuso do app. */
  startDate: string;
  endDate: string;
  /** HH:mm no fuso do app; null em evento de dia inteiro. */
  startTime: string | null;
  endTime: string | null;
  startsAt: string | null;
  endsAt: string | null;
  recurring: boolean;
  /** Esta ocorrência foi mudada em relação ao resto da série. */
  edited: boolean;
}

const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);

/** Quantos dias o evento atravessa além do primeiro (0 = termina no mesmo dia). */
function spanDays(e: EventRecord): number {
  if (e.all_day) return diffDays(e.start_date as string, e.end_date as string);
  return diffDays(utcIsoToZoned(e.starts_at as string).date, utcIsoToZoned(e.ends_at as string).date);
}

function build(event: EventRecord, originalStart: string, over: EventExceptionRecord | undefined, startsAt: string | null, endsAt: string | null, startDate: string | null, endDate: string | null): Occurrence {
  const allDay = event.all_day === 1;
  let sAt = startsAt;
  let eAt = endsAt;
  let sDate = startDate;
  let eDate = endDate;
  if (over) {
    if (allDay && over.start_date && over.end_date) { sDate = over.start_date; eDate = over.end_date; }
    if (!allDay && over.starts_at && over.ends_at) { sAt = over.starts_at; eAt = over.ends_at; }
  }
  const s = sAt ? utcIsoToZoned(sAt) : null;
  const e = eAt ? utcIsoToZoned(eAt) : null;
  return {
    key: `${event.id}@${originalStart}`,
    eventId: event.id,
    originalStart,
    title: over?.title ?? event.title,
    description: over?.description ?? event.description,
    location: over?.location ?? event.location,
    url: event.url,
    categoryId: event.category_id,
    allDay,
    startDate: allDay ? (sDate as string) : (s as { date: string }).date,
    endDate: allDay ? (eDate as string) : (e as { date: string }).date,
    startTime: s ? s.time : null,
    endTime: e ? e.time : null,
    startsAt: sAt,
    endsAt: eAt,
    recurring: event.recurrence_rule !== null,
    edited: over !== undefined,
  };
}

/**
 * Todas as ocorrências que tocam o período [from, to] (datas do dia do usuário, inclusive),
 * com cancelamentos e mudanças de uma ocorrência já aplicados, em ordem de início.
 * Eventos de vários dias aparecem se qualquer dia deles cair no período.
 */
export function expandEvents(events: EventRecord[], exceptions: EventExceptionRecord[], from: string, to: string): Occurrence[] {
  const out: Occurrence[] = [];
  const byEvent = new Map<string, Map<string, EventExceptionRecord>>();
  for (const x of live(exceptions)) {
    const map = byEvent.get(x.event_id) ?? new Map<string, EventExceptionRecord>();
    map.set(x.original_start, x);
    byEvent.set(x.event_id, map);
  }

  for (const event of live(events)) {
    const exceptionsOf = byEvent.get(event.id);
    const allDay = event.all_day === 1;
    const firstDate = allDay ? (event.start_date as string) : utcIsoToZoned(event.starts_at as string).date;
    const span = spanDays(event);
    const time = allDay ? null : utcIsoToZoned(event.starts_at as string).time;
    const durationMs = allDay ? 0 : Date.parse(event.ends_at as string) - Date.parse(event.starts_at as string);

    // datas de início candidatas; olha `span` dias para trás para pegar eventos que começaram antes e ainda estão rolando
    const starts: string[] = event.recurrence_rule
      ? occurrenceDates(parseRule(event.recurrence_rule), firstDate, addDays(from, -span - 1), to)
      : [firstDate];

    // uma ocorrência movida para dentro do período pode ter o início original fora dele
    if (event.recurrence_rule && exceptionsOf) {
      const rule = parseRule(event.recurrence_rule);
      for (const x of exceptionsOf.values()) {
        if (x.cancelled === 1) continue;
        const original = allDay ? x.original_start : utcIsoToZoned(x.original_start).date;
        if (!starts.includes(original) && occurrenceDates(rule, firstDate, original, original).length === 1) starts.push(original);
      }
    }

    for (const date of starts) {
      let occ: Occurrence;
      if (allDay) {
        occ = build(event, date, exceptionsOf?.get(date), null, null, date, addDays(date, span));
      } else {
        const startsAt = zonedToUtcIso(date, time as string);
        const endsAt = new Date(Date.parse(startsAt) + durationMs).toISOString();
        occ = build(event, startsAt, exceptionsOf?.get(startsAt), startsAt, endsAt, null, null);
      }
      const x = exceptionsOf?.get(occ.originalStart);
      if (x && x.cancelled === 1) continue;
      if (occ.endDate < from || occ.startDate > to) continue;
      out.push(occ);
    }
  }
  return out.sort(compareOccurrences);
}

/** Dia inteiro primeiro, depois por horário, depois por título. */
export function compareOccurrences(a: Occurrence, b: Occurrence): number {
  if (a.startDate !== b.startDate) return a.startDate < b.startDate ? -1 : 1;
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  const ta = a.startTime ?? '';
  const tb = b.startTime ?? '';
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.title.localeCompare(b.title, 'pt-BR');
}

/** Agrupa por dia (cada evento de vários dias aparece em todos os dias que ocupa dentro do período). */
export function groupByDay(occurrences: Occurrence[], from: string, to: string): Map<string, Occurrence[]> {
  const days = new Map<string, Occurrence[]>();
  for (let d = from; d <= to; d = addDays(d, 1)) days.set(d, []);
  for (const o of occurrences) {
    for (let d = o.startDate < from ? from : o.startDate; d <= o.endDate && d <= to; d = addDays(d, 1)) days.get(d)?.push(o);
  }
  return days;
}
