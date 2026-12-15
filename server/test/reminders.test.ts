import { describe, expect, it } from 'vitest';
import { applyOps } from '../src/sync/apply.ts';
import { makeValidator } from '../src/sync/validation.ts';
import { DEV_A, at, getRow, op, setup, uid } from './helpers.ts';

const reminder = (over: Record<string, unknown> = {}) => ({
  id: '5d1c6f0e-8a3b-5c42-9e17-0b6a4d2f8c31', // UUID v5, como o app gera (um aviso por alvo e antecedência)
  target_type: 'task', target_id: uid(), offset_minutes: 30, remind_at: at(60), notified_at: null,
  created_at: at(0), updated_at: at(0), deleted_at: null, device_id: DEV_A, ...over,
});

describe('avisos (reminders) no servidor', () => {
  it('aceita o aviso do app e guarda o instante do disparo e o "já avisado"', () => {
    const { db, registry, ctx } = setup();
    const r = reminder();
    expect(applyOps(db, registry, ctx, [op('reminders', r)], { validate: makeValidator(registry) }).map((x) => x.status)).toEqual(['applied']);
    expect(getRow(db, 'reminders', r.id)).toMatchObject({ target_type: 'task', offset_minutes: 30, remind_at: at(60), notified_at: null });
    // outro aparelho avisa: o registro mais novo marca notified_at e vence
    const avisado = { ...r, notified_at: at(61), updated_at: at(61) };
    expect(applyOps(db, registry, ctx, [op('reminders', avisado)], { validate: makeValidator(registry) }).map((x) => x.status)).toEqual(['applied']);
    expect(getRow(db, 'reminders', r.id)?.notified_at).toBe(at(61));
  });

  it('recusa alvo que não é UUID e disparo sem formato de data/hora UTC', () => {
    const { db, registry, ctx } = setup();
    const results = applyOps(db, registry, ctx, [
      op('reminders', reminder({ id: uid(), target_id: 'minha-tarefa' })),
      op('reminders', reminder({ id: uid(), remind_at: '2026-11-28 10:00' })),
    ], { validate: makeValidator(registry) });
    expect(results.map((x) => x.status)).toEqual(['rejected', 'rejected']);
  });
});
