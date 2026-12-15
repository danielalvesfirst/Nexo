import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../lib/errors.ts';
import { reminderId } from '../../lib/ids.ts';
import type { RecordContext } from '../../lib/records.ts';
import { createMemoryStorage } from '../../services/sync/memory-storage.ts';
import { createSyncStore } from '../../services/sync/store.ts';
import { at } from '../../services/sync/testing.ts';
import type { ReminderRecord } from '../../types/records.ts';
import { createEventsService } from '../agenda/event-service.ts';
import { createTasksService } from '../tasks/task-service.ts';
import { offsetLabel, whenText } from './domain.ts';
import { createRemindersService } from './reminder-service.ts';

// Relógio de teste: minuto 0 = 28/11/2026 06:00 em São Paulo (09:00 UTC).
function setup() {
  let clock = 0;
  let n = 0;
  const store = createSyncStore(createMemoryStorage());
  const ctx: RecordContext = { userId: 'u1', deviceId: 'dev-a', now: () => at(clock), newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
  const deps = { store, context: async () => ctx };
  const reminders = createRemindersService(deps);
  const events = createEventsService(deps);
  const tasks = createTasksService(deps);
  const setClock = (minute: number) => { clock = minute; };
  const failure = async (p: Promise<unknown>) => {
    try { await p; } catch (e) { return e instanceof ValidationError ? e.message : `OUTRO ERRO: ${String(e)}`; }
    return 'não falhou';
  };
  const all = async () => ((await store.all('reminders')) as ReminderRecord[]).filter((r) => !r.deleted_at);
  return { store, reminders, events, tasks, setClock, failure, all };
}

describe('criar avisos', () => {
  it('evento: avisa a antecedência escolhida antes do início', async () => {
    const { reminders, events } = setup();
    const e = await events.createEvent({ title: 'Aula', startDate: '2026-11-28', startTime: '10:00' }); // 13:00 UTC
    const r = await reminders.add('event', e.id, 30);
    expect(r).toMatchObject({ target_type: 'event', target_id: e.id, offset_minutes: 30, remind_at: '2026-11-28T12:30:00.000Z', notified_at: null });
  });

  it('tarefa: usa a hora planejada; só com prazo, avisa às 9h do dia', async () => {
    const { reminders, tasks } = setup();
    const a = await tasks.createTask({ title: 'A', due_date: '2026-11-29' });
    const b = await tasks.createTask({ title: 'B', due_date: '2026-11-29', planned_start: '2026-11-29T20:00:00.000Z' });
    expect((await reminders.add('task', a.id, 0)).remind_at).toBe('2026-11-29T12:00:00.000Z'); // 9h em São Paulo
    expect((await reminders.add('task', a.id, 1440)).remind_at).toBe('2026-11-28T12:00:00.000Z'); // 1 dia antes
    expect((await reminders.add('task', b.id, 15)).remind_at).toBe('2026-11-29T19:45:00.000Z');
  });

  it('recusa com mensagem em português: sem data, no passado, concluída, antecedência inválida, alvo sumido', async () => {
    const { reminders, events, tasks, failure } = setup();
    const noDate = await tasks.createTask({ title: 'sem prazo' });
    expect(await failure(reminders.add('task', noDate.id, 0))).toBe('Dê um prazo à tarefa para ela poder avisar.');
    const soon = await events.createEvent({ title: 'Já já', startDate: '2026-11-28', startTime: '06:20' });
    expect(await failure(reminders.add('event', soon.id, 30))).toBe('Esse aviso cairia no passado. Escolha uma antecedência menor.');
    const done = await tasks.createTask({ title: 'feita', due_date: '2026-11-30' });
    await tasks.updateTask(done.id, { status: 'done' });
    expect(await failure(reminders.add('task', done.id, 0))).toBe('Tarefa concluída não precisa de aviso.');
    expect(await failure(reminders.add('event', soon.id, -5))).toMatch(/antecedência/);
    expect(await failure(reminders.add('event', soon.id, 1.5))).toMatch(/antecedência/);
    expect(await failure(reminders.add('event', '00000000-0000-4000-8000-0000000000ff', 0))).toBe('Esse evento não existe mais.');
    expect(await failure(reminders.add('task', '00000000-0000-4000-8000-0000000000ff', 0))).toBe('Essa tarefa não existe mais.');
  });

  it('o mesmo aviso (alvo + antecedência) é um registro só; tirar e pôr de novo reaproveita', async () => {
    const { reminders, events, all } = setup();
    const e = await events.createEvent({ title: 'X', startDate: '2026-11-29', startTime: '10:00' });
    const a = await reminders.add('event', e.id, 10);
    const b = await reminders.add('event', e.id, 10);
    expect(b.id).toBe(a.id);
    expect(a.id).toBe(reminderId('event', e.id, 10));
    await reminders.remove(a.id);
    expect(await all()).toHaveLength(0);
    expect((await reminders.add('event', e.id, 10)).id).toBe(a.id);
    expect(await all()).toHaveLength(1);
    expect((await reminders.list('event', e.id)).map((r) => r.offset_minutes)).toEqual([10]);
  });
});

describe('avisar na hora', () => {
  it('só devolve depois da hora e uma única vez', async () => {
    const { reminders, events, setClock } = setup();
    const e = await events.createEvent({ title: 'Reunião', location: 'Sala 2', startDate: '2026-11-28', startTime: '10:00' });
    await reminders.add('event', e.id, 30); // 09:30 em SP = minuto 210
    setClock(209);
    expect(await reminders.takeDue()).toEqual([]);
    setClock(211);
    const due = await reminders.takeDue();
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ targetType: 'event', targetId: e.id, title: 'Reunião', body: 'Evento · Hoje às 10:00 · Sala 2' });
    expect(await reminders.takeDue()).toEqual([]);
  });

  it('tarefa concluída ou removida não avisa', async () => {
    const { reminders, tasks, setClock } = setup();
    const a = await tasks.createTask({ title: 'A', due_date: '2026-11-28' });
    const b = await tasks.createTask({ title: 'B', due_date: '2026-11-28' });
    await reminders.add('task', a.id, 60);
    await reminders.add('task', b.id, 60);
    await tasks.updateTask(a.id, { status: 'done' });
    await tasks.removeTask(b.id);
    setClock(400);
    expect(await reminders.takeDue()).toEqual([]);
  });

  it('aviso que ficou para trás (app fechado) aparece se tiver até 6 h; mais velho é descartado em silêncio', async () => {
    const { reminders, events, setClock, all } = setup();
    const e = await events.createEvent({ title: 'Cedo', startDate: '2026-11-28', startTime: '07:00' }); // minuto 60
    const f = await events.createEvent({ title: 'Cedíssimo', startDate: '2026-11-28', startTime: '06:30' }); // minuto 30
    await reminders.add('event', e.id, 0);
    await reminders.add('event', f.id, 0);
    setClock(60 + 5 * 60); // 5 h depois do primeiro (e 5 h 30 do segundo)
    expect((await reminders.takeDue()).map((d) => d.title)).toEqual(['Cedo', 'Cedíssimo']);
    // outro cenário: abre o app 7 h depois
    const t = setup();
    const g = await t.events.createEvent({ title: 'Velho', startDate: '2026-11-28', startTime: '07:00' });
    await t.reminders.add('event', g.id, 0);
    t.setClock(60 + 7 * 60);
    expect(await t.reminders.takeDue()).toEqual([]);
    expect((await t.all())[0].notified_at).not.toBeNull();
    expect((await all()).length).toBe(2);
  });
});

describe('acompanhar o alvo (reconcile)', () => {
  it('mudou a hora do evento: o disparo muda e volta a valer, mesmo se já tinha avisado', async () => {
    const { reminders, events, setClock, all } = setup();
    const e = await events.createEvent({ title: 'Consulta', startDate: '2026-11-28', startTime: '10:00' });
    await reminders.add('event', e.id, 30); // 12:30Z
    setClock(211);
    expect(await reminders.takeDue()).toHaveLength(1);
    setClock(212);
    await events.updateEvent(e.id, { startTime: '14:00', endTime: '15:00' }); // 17:00Z
    await reminders.reconcile();
    expect((await all())[0]).toMatchObject({ remind_at: '2026-11-28T16:30:00.000Z', notified_at: null });
  });

  it('mudou o prazo da tarefa: o aviso vai junto', async () => {
    const { reminders, tasks, all } = setup();
    const t = await tasks.createTask({ title: 'Entregar', due_date: '2026-11-30' });
    await reminders.add('task', t.id, 60);
    await tasks.updateTask(t.id, { due_date: '2026-12-02' });
    await reminders.reconcile();
    expect((await all())[0].remind_at).toBe('2026-12-02T11:00:00.000Z');
  });

  it('não grava nada quando nada mudou', async () => {
    const { reminders, events, store } = setup();
    const e = await events.createEvent({ title: 'X', startDate: '2026-11-29', startTime: '10:00' });
    await reminders.add('event', e.id, 30);
    const before = (await store.stats()).pending;
    await reminders.reconcile();
    await reminders.reconcile();
    expect((await store.stats()).pending).toBe(before);
  });

  it('evento que se repete: depois de avisar, passa para a próxima data; data cancelada é pulada', async () => {
    const { reminders, events, setClock, all } = setup();
    const e = await events.createEvent({ title: 'Stand-up', startDate: '2026-11-28', startTime: '10:00', rule: 'FREQ=DAILY' });
    const r = await reminders.add('event', e.id, 15); // hoje 09:45 SP = 12:45Z
    expect(r.remind_at).toBe('2026-11-28T12:45:00.000Z');
    setClock(226); // 09:46 SP
    expect(await reminders.takeDue()).toHaveLength(1);
    await events.cancelOccurrence(e.id, '2026-11-29T13:00:00.000Z'); // some o dia 29
    await reminders.reconcile();
    expect((await all())[0]).toMatchObject({ remind_at: '2026-11-30T12:45:00.000Z', notified_at: null });
    // e o dia 30 avisa normalmente
    setClock(226 + 2 * 24 * 60);
    expect((await reminders.takeDue()).map((d) => d.title)).toEqual(['Stand-up']);
  });

  it('uma data movida de lugar avisa no novo horário e com o título dela', async () => {
    const { reminders, events, setClock, all } = setup();
    const e = await events.createEvent({ title: 'Aula', startDate: '2026-11-28', startTime: '19:00', rule: 'FREQ=WEEKLY' });
    await events.editOccurrence(e.id, '2026-11-28T22:00:00.000Z', { title: 'Aula (prova)', startTime: '20:00', endTime: '21:00' });
    const r = await reminders.add('event', e.id, 60);
    expect(r.remind_at).toBe('2026-11-28T22:00:00.000Z'); // a aula agora é 20:00 em SP (23:00Z); 1 h antes = 19:00 em SP
    expect(await all()).toHaveLength(1);
    setClock(13 * 60 + 1); // 19:01 em SP
    expect((await reminders.takeDue()).map((d) => d.title)).toEqual(['Aula (prova)']);
  });

  it('evento de dia inteiro avisa às 9h', async () => {
    const { reminders, events } = setup();
    const e = await events.createEvent({ title: 'Feriado', allDay: true, startDate: '2026-12-25' });
    expect((await reminders.add('event', e.id, 0)).remind_at).toBe('2026-12-25T12:00:00.000Z');
    expect((await reminders.add('event', e.id, 1440)).remind_at).toBe('2026-12-24T12:00:00.000Z');
  });
});

describe('textos', () => {
  it('antecedências e quando', () => {
    expect([0, 5, 90, 120, 1440, 2880].map(offsetLabel)).toEqual(['Na hora', '5 min antes', '1 h 30 min antes', '2 h antes', '1 dia antes', '2 dias antes']);
    expect(whenText('2026-11-28T22:00:00.000Z', false, '2026-11-28')).toBe('Hoje às 19:00');
    expect(whenText('2026-11-29T22:00:00.000Z', false, '2026-11-28')).toBe('Amanhã às 19:00');
    expect(whenText('2026-12-10T12:00:00.000Z', true, '2026-11-28')).toBe('10/12, dia inteiro');
  });
});
