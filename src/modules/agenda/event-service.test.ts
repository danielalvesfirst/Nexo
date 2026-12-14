import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../lib/errors.ts';
import type { RecordContext } from '../../lib/records.ts';
import { createMemoryStorage } from '../../services/sync/memory-storage.ts';
import { createSyncStore } from '../../services/sync/store.ts';
import { at } from '../../services/sync/testing.ts';
import type { EventExceptionRecord, EventRecord } from '../../types/records.ts';
import { groupByDay } from './domain.ts';
import { createEventsService, eventToForm } from './event-service.ts';

function setup() {
  let clock = 0;
  let n = 0;
  const store = createSyncStore(createMemoryStorage());
  const ctx: RecordContext = { userId: 'u1', deviceId: 'dev-a', now: () => at(clock), newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
  const svc = createEventsService({ store, context: async () => ctx });
  const tick = (m = 1) => { clock += m; };
  const failure = async (p: Promise<unknown>) => {
    try { await p; } catch (e) { return e instanceof ValidationError ? e.message : `OUTRO ERRO: ${String(e)}`; }
    return 'não falhou';
  };
  return { store, svc, tick, failure };
}

describe('criar e editar eventos', () => {
  it('evento com hora: guarda em UTC e mostra no fuso do app (São Paulo, UTC-3)', async () => {
    const { svc, store } = setup();
    const e = await svc.createEvent({ title: '  Aula   de   BD ', startDate: '2026-12-14', startTime: '19:00', endTime: '22:30' });
    expect(e).toMatchObject({ title: 'Aula de BD', all_day: 0, starts_at: '2026-12-14T22:00:00.000Z', ends_at: '2026-12-15T01:30:00.000Z', start_date: null, end_date: null });
    expect(eventToForm(e)).toMatchObject({ startDate: '2026-12-14', startTime: '19:00', endDate: '2026-12-14', endTime: '22:30' });
    expect((await store.stats()).pending).toBe(1);
  });

  it('sem horário de fim, dura 1 hora; dia inteiro usa só datas', async () => {
    const { svc } = setup();
    const a = await svc.createEvent({ title: 'Reunião', startDate: '2026-12-14', startTime: '10:00' });
    expect(a.ends_at).toBe('2026-12-14T14:00:00.000Z');
    const b = await svc.createEvent({ title: 'Feriado', allDay: true, startDate: '2026-12-25' });
    expect(b).toMatchObject({ all_day: 1, start_date: '2026-12-25', end_date: '2026-12-25', starts_at: null, ends_at: null });
  });

  it('recusa entradas inválidas com mensagem em português e não grava nada', async () => {
    const { svc, failure, store } = setup();
    const base = { title: 'x', startDate: '2026-12-14', startTime: '10:00' };
    expect(await failure(svc.createEvent({ ...base, title: '  ' }))).toBe('Dê um título ao evento.');
    expect(await failure(svc.createEvent({ ...base, startDate: '2026-02-30' }))).toBe('Data de início inválida.');
    expect(await failure(svc.createEvent({ ...base, startTime: '25:00' }))).toMatch(/Horário de início/);
    expect(await failure(svc.createEvent({ ...base, startTime: null }))).toMatch(/Horário de início/);
    expect(await failure(svc.createEvent({ ...base, endTime: '09:00' }))).toBe('O fim precisa ser depois do início.');
    expect(await failure(svc.createEvent({ ...base, endDate: '2026-12-13' }))).toBe('O fim não pode ser antes do início.');
    expect(await failure(svc.createEvent({ ...base, url: 'ftp://x' }))).toMatch(/http/);
    expect(await failure(svc.createEvent({ ...base, rule: 'FREQ=HOURLY' }))).toBe('Repetição não suportada.');
    expect(await failure(svc.createEvent({ ...base, rule: 'FREQ=DAILY;UNTIL=2026-12-01' }))).toMatch(/termina antes/);
    expect((await store.stats()).pending).toBe(0);
  });

  it('editar sem mudar nada não conta como edição; trocar para dia inteiro descarta a hora', async () => {
    const { svc, tick, store } = setup();
    const e = await svc.createEvent({ title: 'a', startDate: '2026-12-14', startTime: '10:00' });
    tick();
    expect(await svc.updateEvent(e.id, { title: 'a' })).toEqual(e);
    const all = await svc.updateEvent(e.id, { allDay: true });
    expect(all).toMatchObject({ all_day: 1, starts_at: null, start_date: '2026-12-14', end_date: '2026-12-14' });
    expect((await store.stats()).pending).toBe(1); // as duas gravações se fundiram
  });

  it('excluir some da agenda e leva as exceções junto', async () => {
    const { svc, tick } = setup();
    const e = await svc.createEvent({ title: 'a', allDay: true, startDate: '2026-12-01', rule: 'FREQ=DAILY' });
    await svc.cancelOccurrence(e.id, '2026-12-02');
    tick();
    await svc.deleteEvent(e.id);
    expect(await svc.occurrencesBetween('2026-12-01', '2026-12-31')).toEqual([]);
  });
});

describe('agenda do período', () => {
  it('mostra eventos únicos e repetidos em ordem, dia inteiro primeiro', async () => {
    const { svc } = setup();
    await svc.createEvent({ title: 'Academia', startDate: '2026-12-07', startTime: '06:00', rule: 'FREQ=WEEKLY;BYDAY=MO,WE' });
    await svc.createEvent({ title: 'Prova', startDate: '2026-12-09', startTime: '08:00' });
    await svc.createEvent({ title: 'Feriado', allDay: true, startDate: '2026-12-09' });
    const days = groupByDay(await svc.occurrencesBetween('2026-12-07', '2026-12-13'), '2026-12-07', '2026-12-13');
    expect(days.get('2026-12-07')!.map((o) => o.title)).toEqual(['Academia']);
    expect(days.get('2026-12-09')!.map((o) => o.title)).toEqual(['Feriado', 'Academia', 'Prova']);
    expect(days.get('2026-12-10')).toEqual([]);
  });

  it('evento de vários dias aparece em todos os dias que ocupa, inclusive se começou antes do período', async () => {
    const { svc } = setup();
    await svc.createEvent({ title: 'Viagem', allDay: true, startDate: '2026-12-05', endDate: '2026-12-09' });
    const occ = await svc.occurrencesBetween('2026-12-08', '2026-12-12');
    expect(occ).toHaveLength(1);
    const days = groupByDay(occ, '2026-12-08', '2026-12-12');
    expect([...days].filter(([, l]) => l.length).map(([d]) => d)).toEqual(['2026-12-08', '2026-12-09']);
  });

  it('evento que passa da meia-noite (no fuso do app) aparece nos dois dias', async () => {
    const { svc } = setup();
    await svc.createEvent({ title: 'Plantão', startDate: '2026-12-10', startTime: '22:00', endDate: '2026-12-11', endTime: '02:00' });
    const days = groupByDay(await svc.occurrencesBetween('2026-12-10', '2026-12-11'), '2026-12-10', '2026-12-11');
    expect(days.get('2026-12-10')).toHaveLength(1);
    expect(days.get('2026-12-11')).toHaveLength(1);
  });
});

describe('uma ocorrência de evento que se repete', () => {
  async function weekly() {
    const ctx = setup();
    const e = await ctx.svc.createEvent({ title: 'Aula', startDate: '2026-12-07', startTime: '19:00', endTime: '21:00', rule: 'FREQ=WEEKLY' });
    ctx.tick();
    return { ...ctx, e };
  }
  const startOf = (date: string) => `${date}T22:00:00.000Z`; // 19:00 em São Paulo

  it('cancelar uma só tira só ela, e desfazer a traz de volta', async () => {
    const { svc, e, tick } = await weekly();
    await svc.cancelOccurrence(e.id, startOf('2026-12-14'));
    expect((await svc.occurrencesBetween('2026-12-07', '2026-12-28')).map((o) => o.startDate)).toEqual(['2026-12-07', '2026-12-21', '2026-12-28']);
    tick();
    await svc.restoreOccurrence(e.id, startOf('2026-12-14'));
    expect(await svc.occurrencesBetween('2026-12-07', '2026-12-28')).toHaveLength(4);
  });

  it('mudar uma só: título e horário; as outras seguem o evento', async () => {
    const { svc, e } = await weekly();
    await svc.editOccurrence(e.id, startOf('2026-12-14'), { title: 'Aula extra', startTime: '08:00', endTime: '10:00' });
    const occ = await svc.occurrencesBetween('2026-12-07', '2026-12-21');
    expect(occ.map((o) => [o.startDate, o.title, o.startTime, o.edited])).toEqual([
      ['2026-12-07', 'Aula', '19:00', false],
      ['2026-12-14', 'Aula extra', '08:00', true],
      ['2026-12-21', 'Aula', '19:00', false],
    ]);
  });

  it('mover para outro dia: aparece no dia novo mesmo que o período não inclua o dia original', async () => {
    const { svc, e } = await weekly();
    await svc.editOccurrence(e.id, startOf('2026-12-14'), { startDate: '2026-12-30' });
    expect((await svc.occurrencesBetween('2026-12-29', '2026-12-31')).map((o) => [o.startDate, o.startTime, o.endTime])).toEqual([['2026-12-30', '19:00', '21:00']]);
    expect((await svc.occurrencesBetween('2026-12-14', '2026-12-14'))).toEqual([]);
  });

  it('mexer duas vezes na mesma ocorrência reaproveita a exceção (id fixo) e a segunda parte da primeira', async () => {
    const { svc, e, store, tick } = await weekly();
    await svc.editOccurrence(e.id, startOf('2026-12-14'), { startDate: '2026-12-15' });
    tick();
    await svc.editOccurrence(e.id, startOf('2026-12-14'), { startTime: '20:00', endTime: '21:00' });
    const rows = ((await store.all('event_exceptions')) as EventExceptionRecord[]).filter((x) => !x.deleted_at);
    expect(rows).toHaveLength(1);
    const [o] = await svc.occurrencesBetween('2026-12-15', '2026-12-15');
    expect([o.startDate, o.startTime]).toEqual(['2026-12-15', '20:00']);
  });

  it('recusa ocorrência que não existe e evento que não se repete', async () => {
    const { svc, e, failure } = await weekly();
    const once = await svc.createEvent({ title: 'x', startDate: '2026-12-10', startTime: '10:00' });
    expect(await failure(svc.cancelOccurrence(e.id, startOf('2026-12-15')))).toBe('Essa repetição não existe.');
    expect(await failure(svc.cancelOccurrence(once.id, '2026-12-10T13:00:00.000Z'))).toBe('Esse evento não se repete.');
    expect(await failure(svc.editOccurrence(e.id, startOf('2026-12-14'), { startTime: '20:00', endTime: '19:30' }))).toBe('O fim precisa ser depois do início.');
  });

  it('"esta e as próximas" termina a série no dia anterior; na primeira, remove o evento', async () => {
    const { svc, e, store, tick } = await weekly();
    await svc.endSeriesFrom(e.id, startOf('2026-12-21'));
    expect(((await store.get('events', e.id)) as EventRecord).recurrence_rule).toBe('FREQ=WEEKLY;UNTIL=20261220');
    expect((await svc.occurrencesBetween('2026-12-01', '2027-03-01')).map((o) => o.startDate)).toEqual(['2026-12-07', '2026-12-14']);
    tick();
    await svc.endSeriesFrom(e.id, startOf('2026-12-07'));
    expect(await svc.occurrencesBetween('2026-12-01', '2027-03-01')).toEqual([]);
  });

  it('dia inteiro repetido: exceções usam a data como chave', async () => {
    const { svc } = setup();
    const e = await svc.createEvent({ title: 'Pagar luz', allDay: true, startDate: '2026-12-10', rule: 'FREQ=MONTHLY' });
    await svc.cancelOccurrence(e.id, '2027-01-10');
    await svc.editOccurrence(e.id, '2027-02-10', { startDate: '2027-02-12' });
    expect((await svc.occurrencesBetween('2026-12-01', '2027-03-31')).map((o) => o.startDate)).toEqual(['2026-12-10', '2027-02-12', '2027-03-10']);
  });
});
