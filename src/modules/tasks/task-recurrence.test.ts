import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../lib/errors.ts';
import { nextSubtaskId, nextTaskId, reminderId, taskTagId } from '../../lib/ids.ts';
import type { RecordContext } from '../../lib/records.ts';
import { createMemoryStorage } from '../../services/sync/memory-storage.ts';
import { createSyncStore } from '../../services/sync/store.ts';
import { at } from '../../services/sync/testing.ts';
import type { ReminderRecord, SubtaskRecord, TaskRecord, TaskTagRecord } from '../../types/records.ts';
import { createRemindersService } from '../reminders/reminder-service.ts';
import { createTasksService } from './task-service.ts';
import { nextTaskDue } from './task-recurrence.ts';

describe('nextTaskDue (a próxima data depois de concluir)', () => {
  it('a primeira data da regra depois do prazo', () => {
    expect(nextTaskDue('FREQ=DAILY', '2026-11-28', '2026-11-20')).toEqual({ due: '2026-11-29', rule: 'FREQ=DAILY' });
    expect(nextTaskDue('FREQ=WEEKLY;BYDAY=MO,WE', '2026-11-30', '2026-11-30')?.due).toBe('2026-12-02'); // seg → qua
    expect(nextTaskDue('FREQ=MONTHLY', '2026-01-31', '2026-01-31')?.due).toBe('2026-03-31'); // fevereiro não tem dia 31: pula
  });

  it('concluir com atraso não gera tarefa já atrasada: conta a partir de hoje', () => {
    expect(nextTaskDue('FREQ=DAILY', '2026-11-20', '2026-11-28')?.due).toBe('2026-11-29');
    // semanal na segunda, concluída na terça 24/11 → segunda 30/11 (a de 23/11 já passou)
    expect(nextTaskDue('FREQ=WEEKLY', '2026-11-16', '2026-11-24')?.due).toBe('2026-11-30');
  });

  it('"N vezes" gasta uma por conclusão e a última não gera próxima', () => {
    expect(nextTaskDue('FREQ=DAILY;COUNT=3', '2026-11-28', '2026-11-28')).toEqual({ due: '2026-11-29', rule: 'FREQ=DAILY;COUNT=2' });
    expect(nextTaskDue('FREQ=DAILY;COUNT=2', '2026-11-29', '2026-11-29')).toEqual({ due: '2026-11-30', rule: 'FREQ=DAILY;COUNT=1' });
    expect(nextTaskDue('FREQ=DAILY;COUNT=1', '2026-11-30', '2026-11-30')).toBeNull();
  });

  it('"até uma data": termina quando a próxima passaria do limite', () => {
    expect(nextTaskDue('FREQ=DAILY;UNTIL=20261129', '2026-11-28', '2026-11-28')?.due).toBe('2026-11-29');
    expect(nextTaskDue('FREQ=DAILY;UNTIL=20261129', '2026-11-29', '2026-11-29')).toBeNull();
  });

  it('29 de fevereiro todo ano: acha o próximo ano bissexto', () => {
    expect(nextTaskDue('FREQ=YEARLY', '2028-02-29', '2028-02-29')?.due).toBe('2032-02-29');
  });
});

function setup() {
  let clock = 0;
  let n = 0;
  const store = createSyncStore(createMemoryStorage());
  const ctx: RecordContext = { userId: 'u1', deviceId: 'dev-a', now: () => at(clock), newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
  const svc = createTasksService({ store, context: async () => ctx });
  const reminders = createRemindersService({ store, context: async () => ctx });
  const tick = (m = 1) => { clock += m; };
  const failure = async (p: Promise<unknown>) => {
    try { await p; } catch (e) { return e instanceof ValidationError ? e.message : `OUTRO ERRO: ${String(e)}`; }
    return 'não falhou';
  };
  const live = async () => ((await store.all('tasks')) as TaskRecord[]).filter((t) => !t.deleted_at);
  return { store, svc, reminders, tick, failure, live };
}

describe('tarefa que se repete', () => {
  it('guarda a regra em forma canônica e exige prazo', async () => {
    const { svc, failure } = setup();
    const t = await svc.createTask({ title: 'Regar', due_date: '2026-11-28', recurrence_rule: 'rrule:freq=weekly;byday=we,mo' });
    expect(t.recurrence_rule).toBe('FREQ=WEEKLY;BYDAY=MO,WE');
    expect(await failure(svc.createTask({ title: 'x', recurrence_rule: 'FREQ=DAILY' }))).toBe('Uma tarefa que se repete precisa de prazo.');
    expect(await failure(svc.createTask({ title: 'x', due_date: '2026-11-28', recurrence_rule: 'FREQ=HOURLY' }))).toBe('Repetição não suportada.');
    expect(await failure(svc.updateTask(t.id, { due_date: null }))).toBe('Uma tarefa que se repete precisa de prazo.');
    expect(await svc.updateTask(t.id, { recurrence_rule: '' })).toMatchObject({ recurrence_rule: null });
    expect(await svc.updateTask(t.id, { due_date: null })).toMatchObject({ due_date: null }); // sem regra, pode tirar o prazo
  });

  it('concluir cria a próxima com os mesmos dados, etiquetas e subtarefas desmarcadas', async () => {
    const { svc, live, store } = setup();
    const project = await svc.createProject({ name: 'Casa' });
    const t = await svc.createTask({ title: 'Lavar roupa', description: 'cesto azul', priority: 3, due_date: '2026-11-28', estimated_minutes: 45, project_id: project.id, recurrence_rule: 'FREQ=WEEKLY' });
    const tag = await svc.addTag(t.id, 'casa');
    const sub = await svc.addSubtask(t.id, 'Separar cores');
    await svc.setSubtaskDone(sub.id, true);

    const { task, next } = await svc.completeTask(t.id);
    expect(task.status).toBe('done');
    expect(next).toMatchObject({
      id: nextTaskId(t.id), title: 'Lavar roupa', description: 'cesto azul', status: 'todo', priority: 3,
      due_date: '2026-12-05', estimated_minutes: 45, project_id: project.id, recurrence_rule: 'FREQ=WEEKLY', completed_at: null,
    });
    expect((await live()).length).toBe(2);
    const links = ((await store.all('task_tags')) as TaskTagRecord[]).filter((l) => !l.deleted_at);
    expect(links.map((l) => l.id).sort()).toEqual([taskTagId(t.id, tag.id), taskTagId(nextTaskId(t.id), tag.id)].sort());
    const subs = ((await store.all('subtasks')) as SubtaskRecord[]).filter((s) => !s.deleted_at && s.task_id === nextTaskId(t.id));
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({ id: nextSubtaskId(nextTaskId(t.id), sub.id), title: 'Separar cores', done: 0 });
  });

  it('o horário planejado acompanha o novo prazo, na mesma hora do relógio', async () => {
    const { svc } = setup();
    const t = await svc.createTask({ title: 'Academia', due_date: '2026-11-28', planned_start: '2026-11-28T20:30:00.000Z', recurrence_rule: 'FREQ=DAILY' });
    const { next } = await svc.completeTask(t.id);
    expect(next).toMatchObject({ due_date: '2026-11-29', planned_start: '2026-11-29T20:30:00.000Z' });
  });

  it('pelo Kanban também: arrastar para Concluída cria a próxima', async () => {
    const { svc, live } = setup();
    const t = await svc.createTask({ title: 'Relatório', due_date: '2026-11-28', recurrence_rule: 'FREQ=MONTHLY' });
    await svc.moveTask(t.id, 'done', null);
    const tasks = await live();
    expect(tasks).toHaveLength(2);
    expect(tasks.find((x) => x.id === nextTaskId(t.id))).toMatchObject({ due_date: '2026-12-28', status: 'todo' });
  });

  it('concluir de novo (ou em outro aparelho) não duplica: o id da próxima é fixo', async () => {
    const { svc, live } = setup();
    const t = await svc.createTask({ title: 'Pagar aluguel', due_date: '2026-11-28', recurrence_rule: 'FREQ=MONTHLY' });
    await svc.completeTask(t.id);
    await svc.updateTask(t.id, { status: 'todo' }); // reabre (a próxima, intocada, some)
    await svc.updateTask(t.id, { status: 'done' });
    expect((await live()).filter((x) => x.status === 'todo')).toHaveLength(1);
    expect((await live()).length).toBe(2);
  });

  it('desfazer (reabrir) remove a próxima só enquanto ninguém mexeu nela', async () => {
    const { svc, live, tick } = setup();
    const a = await svc.createTask({ title: 'A', due_date: '2026-11-28', recurrence_rule: 'FREQ=DAILY' });
    await svc.completeTask(a.id);
    tick();
    await svc.updateTask(a.id, { status: 'todo' });
    expect((await live()).map((t) => t.id)).toEqual([a.id]);

    const b = await svc.createTask({ title: 'B', due_date: '2026-11-28', recurrence_rule: 'FREQ=DAILY' });
    await svc.completeTask(b.id);
    tick();
    await svc.updateTask(nextTaskId(b.id), { priority: 4 }); // o usuário mexeu na próxima
    tick();
    await svc.updateTask(b.id, { status: 'todo' });
    expect((await live()).map((t) => t.id).sort()).toEqual([a.id, b.id, nextTaskId(b.id)].sort());
  });

  it('a última de uma série com "N vezes" não gera próxima; tarefa sem regra nunca gera', async () => {
    const { svc, live } = setup();
    const last = await svc.createTask({ title: 'Última', due_date: '2026-11-28', recurrence_rule: 'FREQ=DAILY;COUNT=1' });
    expect((await svc.completeTask(last.id)).next).toBeNull();
    const plain = await svc.createTask({ title: 'Comum', due_date: '2026-11-28' });
    expect((await svc.completeTask(plain.id)).next).toBeNull();
    expect(await live()).toHaveLength(2);
  });

  it('os avisos da tarefa passam para a próxima, já no novo horário', async () => {
    const { svc, reminders, store } = setup();
    const t = await svc.createTask({ title: 'Vitamina', due_date: '2026-11-29', recurrence_rule: 'FREQ=DAILY' });
    await reminders.add('task', t.id, 60); // 1 h antes das 9h do prazo (a próxima vence 30/11, pois hoje é 28/11)
    const { next } = await svc.completeTask(t.id);
    const copied = ((await store.all('reminders')) as ReminderRecord[]).find((r) => r.id === reminderId('task', (next as TaskRecord).id, 60));
    expect(copied).toMatchObject({ target_id: nextTaskId(t.id), remind_at: '2026-11-30T11:00:00.000Z', notified_at: null });
  });
});
