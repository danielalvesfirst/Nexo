import { describe, expect, it } from 'vitest';
import { applyOps } from '../src/sync/apply.ts';
import { DEV_A, DEV_B, at, count, getRow, note, op, setup, task } from './helpers.ts';

const statuses = (results: { status: string }[]) => results.map((r) => r.status);

describe('applyOps', () => {
  it('insere registros novos e numera cada gravação com server_seq crescente', () => {
    const { db, registry, ctx } = setup();
    const a = task();
    const b = task();
    expect(statuses(applyOps(db, registry, ctx, [op('tasks', a), op('tasks', b)]))).toEqual(['applied', 'applied']);
    expect(getRow(db, 'tasks', a.id)?.server_seq).toBe(1);
    expect(getRow(db, 'tasks', b.id)?.server_seq).toBe(2);
  });

  it('a edição mais recente vence e a mais antiga é descartada como stale', () => {
    const { db, registry, ctx } = setup();
    const v1 = task({ title: 'v1', updated_at: at(10) });
    const v2 = { ...v1, title: 'v2', updated_at: at(20) };
    const antiga = { ...v1, title: 'antiga', updated_at: at(5) };
    const r = applyOps(db, registry, ctx, [op('tasks', v1), op('tasks', v2), op('tasks', antiga)]);
    expect(statuses(r)).toEqual(['applied', 'applied', 'stale']);
    expect(getRow(db, 'tasks', v1.id)?.title).toBe('v2');
    expect(getRow(db, 'tasks', v1.id)?.server_seq).toBe(2); // o stale não gasta server_seq
  });

  it('empate de updated_at desempata pelo maior device_id', () => {
    const { db, registry, ctx } = setup();
    const doA = task({ title: 'A', updated_at: at(10), device_id: DEV_A });
    const doB = { ...doA, title: 'B', device_id: DEV_B };
    const doA2 = { ...doA, title: 'A2', device_id: DEV_A };
    const r = applyOps(db, registry, ctx, [op('tasks', doA), op('tasks', doB), op('tasks', doA2)]);
    expect(statuses(r)).toEqual(['applied', 'applied', 'stale']);
    expect(getRow(db, 'tasks', doA.id)?.title).toBe('B');
  });

  it('reenviar a mesma operação é duplicate e não muda nada, mesmo com conteúdo diferente', () => {
    const { db, registry, ctx } = setup();
    const t = task({ title: 'original', updated_at: at(10) });
    const mesma = op('tasks', t);
    expect(statuses(applyOps(db, registry, ctx, [mesma]))).toEqual(['applied']);
    const reenvio = { ...mesma, record: { ...t, title: 'mudou', updated_at: at(30) } };
    expect(statuses(applyOps(db, registry, ctx, [reenvio]))).toEqual(['duplicate']);
    expect(getRow(db, 'tasks', t.id)?.title).toBe('original');
    expect(getRow(db, 'tasks', t.id)?.server_seq).toBe(1);
  });

  it('ignora o user_id enviado pelo cliente', () => {
    const { db, registry, ctx, userId } = setup();
    const t = task({ user_id: 'outro-usuario' });
    expect(statuses(applyOps(db, registry, ctx, [op('tasks', t)]))).toEqual(['applied']);
    expect(getRow(db, 'tasks', t.id)?.user_id).toBe(userId);
  });

  it('rejeita só a operação inválida e aplica as outras', () => {
    const { db, registry, ctx } = setup();
    const semTitulo: Record<string, unknown> = task();
    delete semTitulo.title;
    const r = applyOps(db, registry, ctx, [
      op('tasks', task()),
      op('xyz', task()),
      op('tasks', task({ status: 'pendente' })), // viola o CHECK do banco
      op('tasks', semTitulo),
      op('tasks', task({ nome_inventado: 1 })),
      op('tasks', task()),
    ]);
    expect(statuses(r)).toEqual(['applied', 'rejected', 'rejected', 'rejected', 'rejected', 'applied']);
    expect(r[1].error).toMatch(/desconhecida/);
    expect(r[2].error).toMatch(/CHECK/);
    expect(r[3].error).toMatch(/ausente/);
    expect(count(db, 'tasks')).toBe(2);
  });

  it('operação rejeitada não fica registrada: reenviada corrigida, é aplicada', () => {
    const { db, registry, ctx } = setup();
    const ruim = op('tasks', task({ status: 'pendente' }));
    expect(statuses(applyOps(db, registry, ctx, [ruim]))).toEqual(['rejected']);
    const corrigida = { ...ruim, record: { ...ruim.record, status: 'todo' } };
    expect(statuses(applyOps(db, registry, ctx, [corrigida]))).toEqual(['applied']);
  });

  it('recusa updated_at no futuro (relógio do aparelho adiantado)', () => {
    const { db, registry, ctx } = setup();
    const r = applyOps(db, registry, ctx, [op('tasks', task({ updated_at: '2026-11-28T13:00:00.000Z' }))]);
    expect(statuses(r)).toEqual(['rejected']);
    expect(r[0].error).toMatch(/futuro/);
  });

  it('exclusão lógica é uma edição como qualquer outra', () => {
    const { db, registry, ctx } = setup();
    const t = task({ updated_at: at(10) });
    applyOps(db, registry, ctx, [op('tasks', t)]);
    applyOps(db, registry, ctx, [op('tasks', { ...t, deleted_at: at(20), updated_at: at(20) }, t.updated_at as string)]);
    expect(getRow(db, 'tasks', t.id)?.deleted_at).toBe(at(20));
    expect(count(db, 'tasks')).toBe(1); // continua na tabela: nada é apagado de verdade
  });
});

describe('notas: edição simultânea', () => {
  const base = () => note({ body: 'base', updated_at: at(0), device_id: DEV_A });

  it('quando a edição que chega vence, a versão que estava no servidor vira cópia', () => {
    const { db, registry, ctx } = setup();
    const v1 = base();
    applyOps(db, registry, ctx, [op('notes', v1)]);
    // A edita offline e envia primeiro; B também partiu da versão v1 e envia depois
    applyOps(db, registry, ctx, [op('notes', { ...v1, body: 'texto do A', updated_at: at(10) }, at(0))]);
    const [res] = applyOps(db, registry, ctx, [
      op('notes', { ...v1, body: 'texto do B', updated_at: at(20), device_id: DEV_B }, at(0)),
    ]);
    expect(res.status).toBe('applied');
    expect(getRow(db, 'notes', v1.id)?.body).toBe('texto do B');
    const copia = getRow(db, 'notes', res.conflict_copy_id);
    expect(copia?.body).toBe('texto do A');
    expect(copia?.conflict_of).toBe(v1.id);
    expect(copia?.title).toMatch(/cópia de conflito/);
    expect(count(db, 'notes')).toBe(2);
  });

  it('quando a edição que chega é a mais antiga, ela é que vira cópia', () => {
    const { db, registry, ctx } = setup();
    const v1 = base();
    applyOps(db, registry, ctx, [op('notes', v1)]);
    applyOps(db, registry, ctx, [op('notes', { ...v1, body: 'texto do B', updated_at: at(20), device_id: DEV_B }, at(0))]);
    const [res] = applyOps(db, registry, ctx, [op('notes', { ...v1, body: 'texto do A', updated_at: at(10) }, at(0))]);
    expect(res.status).toBe('stale');
    expect(getRow(db, 'notes', v1.id)?.body).toBe('texto do B');
    expect(getRow(db, 'notes', res.conflict_copy_id)?.body).toBe('texto do A');
  });

  it('não cria cópia no mesmo aparelho, partindo da versão atual ou com texto igual', () => {
    const { db, registry, ctx } = setup();
    const v1 = base();
    applyOps(db, registry, ctx, [op('notes', v1)]);
    // mesmo aparelho editando duas vezes a partir da mesma base
    const r1 = applyOps(db, registry, ctx, [
      op('notes', { ...v1, body: 'x', updated_at: at(10) }, at(0)),
      op('notes', { ...v1, body: 'y', updated_at: at(20) }, at(0)),
    ]);
    // outro aparelho que já tinha a versão mais nova (partiu dela)
    const r2 = applyOps(db, registry, ctx, [op('notes', { ...v1, body: 'z', updated_at: at(30), device_id: DEV_B }, at(20))]);
    // outro aparelho, sem ter partido da versão atual, mas com exatamente o mesmo texto
    const r3 = applyOps(db, registry, ctx, [op('notes', { ...v1, body: 'z', updated_at: at(40), device_id: DEV_A }, at(0))]);
    for (const r of [...r1, ...r2, ...r3]) expect(r.conflict_copy_id).toBeUndefined();
    expect(count(db, 'notes')).toBe(1);
  });

  it('importação (sem conflitos e sem registrar operações) não cria cópias', () => {
    const { db, registry, ctx } = setup();
    const v1 = base();
    applyOps(db, registry, ctx, [op('notes', v1)]);
    applyOps(db, registry, ctx, [op('notes', { ...v1, body: 'texto do A', updated_at: at(10) }, at(0))]);
    const [res] = applyOps(
      db, registry, ctx,
      [op('notes', { ...v1, body: 'texto do B', updated_at: at(20), device_id: DEV_B }, null)],
      { detectConflicts: false, recordOps: false },
    );
    expect(res.status).toBe('applied');
    expect(count(db, 'notes')).toBe(1);
    expect(count(db, 'applied_ops')).toBe(2); // só as duas operações normais
  });
});
