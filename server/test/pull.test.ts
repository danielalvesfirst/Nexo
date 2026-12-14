import { describe, expect, it } from 'vitest';
import { applyOps } from '../src/sync/apply.ts';
import { pullChanges } from '../src/sync/pull.ts';
import { exportAll } from '../src/sync/transfer.ts';
import { DEV_B, at, habit, op, setup, tag, task } from './helpers.ts';

describe('pullChanges', () => {
  it('devolve só o que veio depois do cursor, sem server_seq dentro do registro', () => {
    const { db, registry, ctx, userId } = setup();
    const a = task();
    const b = task();
    applyOps(db, registry, ctx, [op('tasks', a), op('tasks', b)]);
    const first = pullChanges(db, registry, userId, 0, 100);
    expect(first.changes.map((c) => c.seq)).toEqual([1, 2]);
    expect(first.next_cursor).toBe(2);
    expect(first.has_more).toBe(false);
    expect(first.last_seq).toBe(2);
    expect(first.changes[0].table).toBe('tasks');
    expect(first.changes[0].record.server_seq).toBeUndefined();
    expect(first.changes[0].record.user_id).toBe(userId);

    const empty = pullChanges(db, registry, userId, first.next_cursor, 100);
    expect(empty.changes).toEqual([]);
    expect(empty.next_cursor).toBe(2);
  });

  it('entrega a edição feita offline que só chegou depois (cursor por server_seq, não por updated_at)', () => {
    const { db, registry, ctx, userId } = setup();
    const conhecida = task({ updated_at: at(60) }); // 10:00
    applyOps(db, registry, ctx, [op('tasks', conhecida)]);
    const primeiro = pullChanges(db, registry, userId, 0, 100); // o outro aparelho sincroniza aqui

    // O celular editou às 09:30, offline, e só agora chegou ao servidor
    const tardia = task({ updated_at: at(30), device_id: DEV_B });
    applyOps(db, registry, ctx, [op('tasks', tardia)]);

    const segundo = pullChanges(db, registry, userId, primeiro.next_cursor, 100);
    expect(segundo.changes.map((c) => c.record.id)).toEqual([tardia.id]);
    expect((tardia.updated_at as string) < (conhecida.updated_at as string)).toBe(true);
  });

  it('pagina entre tabelas sem repetir nem perder nada', () => {
    const { db, registry, ctx, userId } = setup();
    const todos = [task(), tag(), habit(), task(), tag(), habit(), task(), tag(), habit()];
    const tabelas = ['tasks', 'tags', 'habits', 'tasks', 'tags', 'habits', 'tasks', 'tags', 'habits'];
    todos.forEach((rec, i) => applyOps(db, registry, ctx, [op(tabelas[i], rec)]));

    const vistos: unknown[] = [];
    let cursor = 0;
    let paginas = 0;
    for (;;) {
      const r = pullChanges(db, registry, userId, cursor, 2);
      vistos.push(...r.changes.map((c) => c.record.id));
      cursor = r.next_cursor;
      paginas += 1;
      if (!r.has_more) break;
    }
    expect(vistos).toEqual(todos.map((t) => t.id)); // todos, na ordem de gravação, sem repetir
    expect(paginas).toBe(5);
  });

  it('inclui registros com exclusão lógica', () => {
    const { db, registry, ctx, userId } = setup();
    const t = task({ deleted_at: at(5), updated_at: at(5) });
    applyOps(db, registry, ctx, [op('tasks', t)]);
    expect(pullChanges(db, registry, userId, 0, 10).changes[0].record.deleted_at).toBe(at(5));
  });
});

describe('exportAll', () => {
  it('exporta todas as tabelas, inclusive excluídos, sem server_seq', () => {
    const { db, registry, ctx, userId } = setup();
    const t = task({ deleted_at: at(5), updated_at: at(5) });
    applyOps(db, registry, ctx, [op('tasks', t), op('tags', tag())]);
    const file = exportAll(db, registry, userId, '2026-11-28T12:00:00.000Z');
    expect(file.app).toBe('nexo');
    expect(file.format_version).toBe(1);
    expect(Object.keys(file.tables)).toHaveLength(20);
    expect(file.tables.tasks).toHaveLength(1);
    expect(file.tables.tags).toHaveLength(1);
    expect(file.tables.notes).toHaveLength(0);
    expect(file.tables.tasks[0].server_seq).toBeUndefined();
    expect(file.tables.tasks[0].deleted_at).toBe(at(5));
  });
});
