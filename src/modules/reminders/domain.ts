import { addDays } from '../../lib/dates.ts';
import { utcIsoToZoned, zonedToUtcIso } from '../../lib/zoned.ts';
import type { EventExceptionRecord, EventRecord, ReminderRecord, TaskRecord } from '../../types/records.ts';
import { expandEvents } from '../agenda/domain.ts';
import type { Occurrence } from '../agenda/domain.ts';
import { parseRule } from '../agenda/recurrence.ts';
import type { Rule } from '../agenda/recurrence.ts';

/** Tarefa só com prazo (sem hora) e evento de dia inteiro avisam neste horário do dia. */
export const DEFAULT_TIME = '09:00';
/** Um aviso que ficou para trás (app fechado) ainda é mostrado se tiver até 6 h; depois disso é descartado em silêncio. */
export const GRACE_MS = 6 * 3_600_000;
/** Antecedências oferecidas na tela, em minutos. */
export const OFFSET_OPTIONS = [0, 5, 10, 15, 30, 60, 120, 1440, 2880] as const;
export const MAX_OFFSET = 40_320; // 4 semanas

export function offsetLabel(minutes: number): string {
  if (minutes === 0) return 'Na hora';
  if (minutes % 1440 === 0) {
    const d = minutes / 1440;
    return d === 1 ? '1 dia antes' : `${d} dias antes`;
  }
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    return minutes % 60 === 0 ? `${h} h antes` : `${h} h ${minutes % 60} min antes`;
  }
  return `${minutes} min antes`;
}

const minus = (iso: string, minutes: number) => new Date(Date.parse(iso) - minutes * 60_000).toISOString();

/** O instante a que o aviso de uma tarefa se refere: a hora planejada, ou as 9h do prazo. Null se a tarefa não tem data. */
export function taskInstant(t: Pick<TaskRecord, 'due_date' | 'planned_start'>): string | null {
  if (t.planned_start) return t.planned_start;
  return t.due_date ? zonedToUtcIso(t.due_date, DEFAULT_TIME) : null;
}

export const taskRemindAt = (t: Pick<TaskRecord, 'due_date' | 'planned_start'>, offset: number): string | null => {
  const at = taskInstant(t);
  return at ? minus(at, offset) : null;
};

export const occurrenceInstant = (o: Occurrence): string => (o.allDay ? zonedToUtcIso(o.startDate, DEFAULT_TIME) : (o.startsAt as string));

/** Quantos dias à frente basta olhar para achar a próxima ocorrência de cada tipo de regra. */
function searchDays(rule: Rule): number {
  switch (rule.freq) {
    case 'DAILY': return rule.interval + 2;
    case 'WEEKLY': return 7 * rule.interval + 8;
    case 'MONTHLY': return 93 * rule.interval;
    case 'YEARLY': return 1500 * Math.min(rule.interval, 4);
  }
}

export interface EventRemind {
  remindAt: string;
  occurrence: Occurrence;
}

/**
 * O próximo disparo do aviso de um evento. Evento único: sempre o seu instante. Evento que se repete: a primeira
 * ocorrência (com cancelamentos e mudanças de uma data já aplicados) cujo aviso cai em `floorMs` ou depois.
 */
export function eventRemind(event: EventRecord, exceptions: EventExceptionRecord[], offset: number, floorMs: number): EventRemind | null {
  const recurring = event.recurrence_rule !== null;
  const firstDate = event.all_day === 1 ? (event.start_date as string) : utcIsoToZoned(event.starts_at as string).date;
  let from = firstDate;
  let to = firstDate;
  if (recurring) {
    let rule: Rule;
    try {
      rule = parseRule(event.recurrence_rule as string);
    } catch {
      return null;
    }
    from = utcIsoToZoned(new Date(floorMs).toISOString()).date;
    to = addDays(from, Math.ceil(offset / 1440) + searchDays(rule));
  }
  const own = exceptions.filter((x) => x.event_id === event.id);
  const list = expandEvents([event], own, from, to)
    .map((occurrence) => ({ occurrence, remindAt: minus(occurrenceInstant(occurrence), offset) }))
    .filter((x) => !recurring || Date.parse(x.remindAt) >= floorMs)
    .sort((a, b) => (a.remindAt < b.remindAt ? -1 : a.remindAt > b.remindAt ? 1 : 0));
  return list[0] ?? null;
}

/** Texto do aviso: "Hoje às 19:00", "Amanhã, dia inteiro", "Prazo hoje"... */
export function whenText(at: string | null, allDay: boolean, today: string): string {
  if (!at) return '';
  const z = utcIsoToZoned(at);
  const day = z.date === today ? 'hoje' : z.date === addDays(today, 1) ? 'amanhã' : z.date.split('-').reverse().slice(0, 2).join('/');
  if (allDay) return `${day.charAt(0).toUpperCase()}${day.slice(1)}, dia inteiro`;
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} às ${z.time}`;
}

export type ReminderView = Pick<ReminderRecord, 'id' | 'target_type' | 'target_id' | 'offset_minutes'>;
