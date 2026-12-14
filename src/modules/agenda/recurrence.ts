import { addDays, addMonths, daysInMonth, diffDays, isDate, weekdayOf } from '../../lib/dates.ts';

/**
 * Recorrência de eventos: um subconjunto do RRULE (RFC 5545) que cobre o uso pessoal.
 * Tudo é calculado em DATAS (AAAA-MM-DD) do dia do usuário; a hora do evento é aplicada depois,
 * no fuso do app, então "toda terça às 9h" continua às 9h mesmo quando muda o horário de verão.
 */
export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface Rule {
  freq: Freq;
  interval: number;
  /** Dias da semana (0 = domingo ... 6 = sábado). Só para WEEKLY. */
  byDay: number[];
  /** Dia do mês (1 a 31). Só para MONTHLY. Vazio = o mesmo dia do início. */
  byMonthDay: number | null;
  /** Total de ocorrências (contando a primeira). */
  count: number | null;
  /** Último dia possível (inclusive). */
  until: string | null;
}

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const FREQS: Freq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
/** Trava de segurança: nenhuma regra gera mais que isso numa consulta. */
const HARD_LIMIT = 5_000;

export class RuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RuleError';
  }
}

/** Lê "FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231". Lança RuleError com mensagem pronta para mostrar. */
export function parseRule(text: string): Rule {
  const rule: Rule = { freq: 'DAILY', interval: 1, byDay: [], byMonthDay: null, count: null, until: null };
  const parts = text.replace(/^RRULE:/i, '').split(';').map((p) => p.trim()).filter(Boolean);
  let hasFreq = false;
  for (const part of parts) {
    const [rawKey, rawValue = ''] = part.split('=');
    const key = rawKey.toUpperCase();
    const value = rawValue.toUpperCase();
    if (key === 'FREQ') {
      if (!FREQS.includes(value as Freq)) throw new RuleError('Repetição não suportada.');
      rule.freq = value as Freq;
      hasFreq = true;
    } else if (key === 'INTERVAL') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 999) throw new RuleError('O intervalo da repetição deve ficar entre 1 e 999.');
      rule.interval = n;
    } else if (key === 'BYDAY') {
      const days = value.split(',').map((c) => DAY_CODES.indexOf(c as (typeof DAY_CODES)[number]));
      if (days.length === 0 || days.some((d) => d < 0)) throw new RuleError('Dia da semana inválido na repetição.');
      rule.byDay = [...new Set(days)].sort((a, b) => a - b);
    } else if (key === 'BYMONTHDAY') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 31) throw new RuleError('Dia do mês inválido na repetição.');
      rule.byMonthDay = n;
    } else if (key === 'COUNT') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 5000) throw new RuleError('O número de repetições deve ficar entre 1 e 5000.');
      rule.count = n;
    } else if (key === 'UNTIL') {
      const d = /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : value;
      if (!isDate(d)) throw new RuleError('Data final da repetição inválida.');
      rule.until = d;
    } else {
      throw new RuleError('Repetição não suportada.');
    }
  }
  if (!hasFreq) throw new RuleError('Repetição sem frequência.');
  if (rule.count !== null && rule.until !== null) throw new RuleError('Use o número de repetições ou a data final, não os dois.');
  if (rule.byDay.length > 0 && rule.freq !== 'WEEKLY') throw new RuleError('Dias da semana só valem para repetição semanal.');
  if (rule.byMonthDay !== null && rule.freq !== 'MONTHLY') throw new RuleError('Dia do mês só vale para repetição mensal.');
  return rule;
}

/** Escreve a regra em forma canônica (a mesma regra sempre vira o mesmo texto). */
export function serializeRule(rule: Rule): string {
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval !== 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.byDay.length > 0) parts.push(`BYDAY=${rule.byDay.map((d) => DAY_CODES[d]).join(',')}`);
  if (rule.byMonthDay !== null) parts.push(`BYMONTHDAY=${rule.byMonthDay}`);
  if (rule.count !== null) parts.push(`COUNT=${rule.count}`);
  if (rule.until !== null) parts.push(`UNTIL=${rule.until.replace(/-/g, '')}`);
  return parts.join(';');
}

/** Segunda-feira da semana de `d` (a semana do app começa na segunda; no RRULE isso é o WKST=MO). */
function weekStart(d: string): string {
  return addDays(d, -((weekdayOf(d) + 6) % 7));
}

/** Datas candidatas do período `index` (0 = o do início), em ordem. O filtro do início/fim é feito por quem chama. */
function periodDates(rule: Rule, start: string, index: number): string[] {
  const step = index * rule.interval;
  switch (rule.freq) {
    case 'DAILY':
      return [addDays(start, step)];
    case 'WEEKLY': {
      const days = rule.byDay.length > 0 ? rule.byDay : [weekdayOf(start)];
      const monday = addDays(weekStart(start), step * 7);
      return days.map((wd) => addDays(monday, (wd + 6) % 7)).sort();
    }
    case 'MONTHLY': {
      const base = addMonths(`${start.slice(0, 7)}-01`, step);
      const wanted = rule.byMonthDay ?? Number(start.slice(8, 10));
      const last = daysInMonth(Number(base.slice(0, 4)), Number(base.slice(5, 7)));
      // dia 31 em mês de 30 dias: pula o mês (é o que o RRULE faz), em vez de cair no dia 30
      return wanted <= last ? [`${base.slice(0, 8)}${String(wanted).padStart(2, '0')}`] : [];
    }
    case 'YEARLY': {
      const year = Number(start.slice(0, 4)) + step;
      const month = Number(start.slice(5, 7));
      const day = Number(start.slice(8, 10));
      return day <= daysInMonth(year, month) ? [`${String(year).padStart(4, '0')}-${start.slice(5, 7)}-${start.slice(8, 10)}`] : [];
    }
  }
}

/** Primeiro dia que o período `index` pode ocupar (serve para saber quando parar de procurar). */
function periodFloor(rule: Rule, start: string, index: number): string {
  const step = index * rule.interval;
  switch (rule.freq) {
    case 'DAILY': return addDays(start, step);
    case 'WEEKLY': return addDays(weekStart(start), step * 7);
    case 'MONTHLY': return addMonths(`${start.slice(0, 7)}-01`, step);
    case 'YEARLY': return `${String(Number(start.slice(0, 4)) + step).padStart(4, '0')}-01-01`;
  }
}

/**
 * Datas de início das ocorrências entre `from` e `to` (inclusive), em ordem.
 * `start` é a primeira data do evento: ela conta como a 1ª ocorrência (para o COUNT) mesmo
 * que não bata com o BYDAY, igual ao Google Agenda.
 */
export function occurrenceDates(rule: Rule, start: string, from: string, to: string): string[] {
  const out: string[] = [];
  const last = rule.until !== null && rule.until < to ? rule.until : to;
  if (last < start || last < from) return out;

  // Sem COUNT dá para pular direto para perto de `from`; com COUNT é preciso contar desde o início.
  let index = 0;
  if (rule.count === null) {
    const unit = rule.freq === 'DAILY' ? 1 : rule.freq === 'WEEKLY' ? 7 : rule.freq === 'MONTHLY' ? 31 : 366;
    index = Math.max(0, Math.floor(diffDays(start, from) / (unit * rule.interval)) - 1);
  }

  let produced = 0; // só importa com COUNT, que nunca pula períodos
  for (let guard = 0; guard < HARD_LIMIT * 4; guard++, index++) {
    if (periodFloor(rule, start, index) > last) break;
    let dates = periodDates(rule, start, index).filter((d) => d >= start);
    if (index === 0 && !dates.includes(start)) dates = [start, ...dates];
    for (const d of dates) {
      if (d > last) return out;
      produced += 1;
      if (rule.count !== null && produced > rule.count) return out;
      if (d >= from) out.push(d);
      if (out.length >= HARD_LIMIT) return out;
    }
  }
  return out;
}

/** Frase curta para a tela: "Toda semana (seg, qua)", "A cada 2 meses, até 31 dez 2026". */
export function describeRule(rule: Rule): string {
  const names = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const every = (one: string, many: string) => (rule.interval === 1 ? `Todo ${one}` : `A cada ${rule.interval} ${many}`);
  let text: string;
  if (rule.freq === 'DAILY') text = rule.interval === 1 ? 'Todo dia' : `A cada ${rule.interval} dias`;
  else if (rule.freq === 'WEEKLY') {
    text = rule.interval === 1 ? 'Toda semana' : `A cada ${rule.interval} semanas`;
    if (rule.byDay.length > 0) text += ` (${rule.byDay.map((d) => names[d]).join(', ')})`;
  } else if (rule.freq === 'MONTHLY') {
    text = rule.interval === 1 ? 'Todo mês' : `A cada ${rule.interval} meses`;
    if (rule.byMonthDay !== null) text += `, dia ${rule.byMonthDay}`;
  } else text = every('ano', 'anos');
  if (rule.count !== null) text += `, ${rule.count} vezes`;
  if (rule.until !== null) text += `, até ${rule.until.split('-').reverse().join('/')}`;
  return text;
}
