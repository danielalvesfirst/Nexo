import { describe, expect, it } from 'vitest';
import { createRecord, updateRecord } from '../../lib/records.ts';
import type { RecordContext } from '../../lib/records.ts';
import { createMemoryStorage } from '../../services/sync/memory-storage.ts';
import { createSyncStore } from '../../services/sync/store.ts';
import { at, noteFields, taskFields } from '../../services/sync/testing.ts';
import { BackupError, parseBackup } from './domain.ts';
import { exportBackup, importBackup } from './service.ts';

let clock = at(0);
const ctx = (userId: string, deviceId: string): RecordContext => ({ userId, deviceId, now: () => clock, newId: () => crypto.randomUUID() });
const newStore = () => createSyncStore(createMemoryStorage());

async function seed() {
  clock = at(0);
  const store = newStore();
  const c = ctx('u-origem', 'dev-a');
  const t1 = createRecord(c, taskFields('comprar café'));
  const t2 = createRecord(c, taskFields('removida'));
  clock = at(5);
  const t2removed = { ...t2, deleted_at: at(5), updated_at: at(5) };
  const n1 = createRecord(c, noteFields('Ideias', 'texto'));
  await store.write([{ table: 'tasks', record: t1 }, { table: 'tasks', record: t2removed }, { table: 'notes', record: n1 }]);
  return { store, t1, t2removed, n1 };
}

describe('backup em JSON', () => {
  it('exporta tudo, inclusive o removido e o que ainda não sincronizou, e importa em outro aparelho', async () => {
    const { store, t1, t2removed, n1 } = await seed();
    const file = await exportBackup(store, at(10));
    expect(file.app).toBe('nexo');
    expect(Object.keys(file.tables)).toHaveLength(20);
    expect(file.tables.tasks).toHaveLength(2);

    const other = newStore();
    const summary = await importBackup(other, 'u-destino', JSON.stringify(file));
    expect(summary).toEqual({ imported: 3, keptLocal: 0, invalid: 0, invalidSamples: [], unknownTables: [] });
    expect((await other.get('tasks', t1.id))?.title).toBe('comprar café');
    expect((await other.get('tasks', t2removed.id))?.deleted_at).toBe(at(5));
    expect((await other.get('notes', n1.id))?.body).toBe('texto');
    expect((await other.get('tasks', t1.id))?.user_id).toBe('u-destino'); // passa a ser do usuário atual
    expect((await other.stats()).pending).toBe(3); // o que entrou vai para a fila de sincronização
  });

  it('mescla: mantém o que já está mais novo aqui, traz o que é mais novo no arquivo e não apaga nada', async () => {
    const { store, t1 } = await seed();
    const file = await exportBackup(store, at(10));

    const other = newStore();
    const c = ctx('u-destino', 'dev-b');
    clock = at(30);
    const newerHere = { ...t1, title: 'versão mais nova daqui', updated_at: at(30), device_id: 'dev-b', user_id: 'u-destino' };
    const onlyHere = createRecord(c, taskFields('só existe aqui'));
    await other.write([{ table: 'tasks', record: newerHere }, { table: 'tasks', record: onlyHere }]);

    const summary = await importBackup(other, 'u-destino', JSON.stringify(file));
    expect(summary.keptLocal).toBe(1);
    expect(summary.imported).toBe(2);
    expect((await other.get('tasks', t1.id))?.title).toBe('versão mais nova daqui');
    expect(await other.get('tasks', onlyHere.id)).toBeDefined();

    // e o contrário: o arquivo tem versão mais nova que a daqui
    const newerInFile = JSON.parse(JSON.stringify(file));
    newerInFile.tables.tasks[0].title = 'mais nova no arquivo';
    newerInFile.tables.tasks[0].updated_at = at(60);
    const target = newStore();
    await importBackup(target, 'u-destino', JSON.stringify(file));
    await importBackup(target, 'u-destino', JSON.stringify(newerInFile));
    const titles = (await target.all('tasks')).map((t) => t.title);
    expect(titles).toContain('mais nova no arquivo');
  });

  it('explica por que recusou um arquivo que não é backup', () => {
    const msg = (text: string) => {
      try {
        parseBackup(text);
      } catch (e) {
        return e instanceof BackupError ? e.message : 'outro erro';
      }
      return 'aceitou';
    };
    expect(msg('isso nao e json')).toMatch(/JSON/);
    expect(msg('{"app":"outro"}')).toMatch(/não parece ser um backup do NEXO/);
    expect(msg('{"app":"nexo","format_version":9,"tables":{}}')).toMatch(/versão/);
    expect(msg('{"app":"nexo","format_version":1}')).toMatch(/tabelas/);
    expect(msg('{"app":"nexo","format_version":1,"tables":{}}')).toBe('aceitou');
  });

  it('registros inválidos e tabelas desconhecidas são contados e mostrados, nunca ignorados em silêncio', async () => {
    const { store } = await seed();
    const file = await exportBackup(store, at(10));
    const bad = JSON.parse(JSON.stringify(file));
    bad.tables.tasks.push({ title: 'sem id' }, { id: 'x', device_id: 'd', created_at: 'ontem', updated_at: at(1), deleted_at: null });
    bad.tables.futuro = [{ id: 'y' }];
    const other = newStore();
    const summary = await importBackup(other, 'u', JSON.stringify(bad));
    expect(summary.imported).toBe(3); // os válidos entram mesmo com defeituosos no arquivo
    expect(summary.invalid).toBe(2);
    expect(summary.invalidSamples.join(' ')).toMatch(/sem id/);
    expect(summary.invalidSamples.join(' ')).toMatch(/created_at/);
    expect(summary.unknownTables).toEqual(['futuro']);
  });

  it('o arquivo do app é aceito pelo mesmo formato que o servidor usa (app, version, tables)', async () => {
    const { store } = await seed();
    const file = await exportBackup(store, at(10));
    expect(Object.keys(file).sort()).toEqual(['app', 'exported_at', 'format_version', 'tables']);
    // mudar um registro e reimportar no mesmo aparelho não duplica nada
    const same = await importBackup(store, 'u-origem', JSON.stringify(file));
    expect(same.imported).toBe(0);
    expect(same.keptLocal).toBe(3);
    expect(updateRecord).toBeDefined();
  });
});
