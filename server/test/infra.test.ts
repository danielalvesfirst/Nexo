import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  authenticate, createLoginLimiter, createSession, revokeAllSessions, revokeSession,
} from '../src/auth.ts';
import { openDatabase } from '../src/db.ts';
import { localDate, runBackup, selectBackupsToDelete } from '../src/jobs.ts';
import { isIsoDate, isIsoDatetime, isUuid } from '../src/lib/formats.ts';
import { uuidV5 } from '../src/lib/uuid.ts';
import { runMigrations } from '../src/migrate.ts';
import { applyOps } from '../src/sync/apply.ts';
import { DEV_A, op, setup, task } from './helpers.ts';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'nexo-test-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('runMigrations', () => {
  it('aplica cada migration uma única vez, em ordem', () => {
    const dir = tmp();
    writeFileSync(join(dir, '002_b.sql'), 'CREATE TABLE b (y INTEGER);');
    writeFileSync(join(dir, '001_a.sql'), 'CREATE TABLE a (x INTEGER);');
    const db = openDatabase(':memory:');
    expect(runMigrations(db, dir)).toEqual(['001_a.sql', '002_b.sql']);
    expect(runMigrations(db, dir)).toEqual([]);
  });

  it('recusa migration já aplicada que foi editada', () => {
    const dir = tmp();
    writeFileSync(join(dir, '001_a.sql'), 'CREATE TABLE a (x INTEGER);');
    const db = openDatabase(':memory:');
    runMigrations(db, dir);
    writeFileSync(join(dir, '001_a.sql'), 'CREATE TABLE a (x INTEGER, z INTEGER);');
    expect(() => runMigrations(db, dir)).toThrow(/alterada/);
  });

  it('migration com erro não deixa nada pela metade', () => {
    const dir = tmp();
    writeFileSync(join(dir, '001_a.sql'), 'CREATE TABLE c (z INTEGER); CREATE TABLE c (z INTEGER);');
    const db = openDatabase(':memory:');
    expect(() => runMigrations(db, dir)).toThrow();
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'c'").get()).toBeUndefined();
    expect(db.prepare('SELECT name FROM schema_migrations').get()).toBeUndefined();
  });

  it('o esquema real cria as 20 tabelas de dados e o registry as reconhece', () => {
    expect(setup().registry.size).toBe(20);
  });
});

describe('sessões', () => {
  const T0 = new Date('2026-11-28T12:00:00.000Z');
  const novaSessao = (env = setup()) => ({
    env,
    s: createSession(env.db, { userId: env.userId, deviceId: DEV_A, deviceName: 'Notebook', ttlDays: 10, now: T0 }),
  });

  it('valida o token e rejeita token errado, expirado ou revogado', () => {
    const { env, s } = novaSessao();
    expect(authenticate(env.db, s.token, T0, 10)?.userId).toBe(env.userId);
    expect(authenticate(env.db, `${s.token}x`, T0, 10)).toBeNull();
    expect(authenticate(env.db, s.token, new Date('2026-12-09T12:00:00.000Z'), 10)).toBeNull(); // 11 dias depois
    const auth = authenticate(env.db, s.token, T0, 10);
    revokeSession(env.db, auth!.sessionId, T0);
    expect(authenticate(env.db, s.token, T0, 10)).toBeNull();
  });

  it('renova a validade de quem continua usando o app', () => {
    const { env, s } = novaSessao();
    const dia9 = new Date('2026-12-07T12:00:00.000Z');
    expect(authenticate(env.db, s.token, dia9, 10)).not.toBeNull();
    const dia15 = new Date('2026-12-13T12:00:00.000Z'); // passaria do original (dia 10), mas foi renovada no dia 9
    expect(authenticate(env.db, s.token, dia15, 10)).not.toBeNull();
  });

  it('trocar a senha encerra todas as sessões', () => {
    const { env, s } = novaSessao();
    revokeAllSessions(env.db, env.userId, T0);
    expect(authenticate(env.db, s.token, T0, 10)).toBeNull();
  });

  it('o banco guarda só o hash do token', () => {
    const { env, s } = novaSessao();
    const row = env.db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
    expect(row.token_hash).not.toBe(s.token);
    expect(row.token_hash).toHaveLength(64);
  });
});

describe('limitador de login', () => {
  it('trava depois de 5 erros e libera ao fim da janela ou após um acerto', () => {
    let agora = 0;
    const l = createLoginLimiter(5, 60_000, () => agora);
    for (let i = 0; i < 4; i++) l.fail('a');
    expect(l.check('a')).toBe(0);
    l.fail('a');
    expect(l.check('a')).toBeGreaterThan(0);
    expect(l.check('b')).toBe(0);
    agora = 61_000;
    expect(l.check('a')).toBe(0);
    l.fail('a');
    l.reset('a');
    expect(l.check('a')).toBe(0);
  });
});

describe('backup diário', () => {
  it('mantém só os N mais recentes e ignora outros arquivos', () => {
    const nomes = [
      'nexo-2026-11-20.db', 'nexo-2026-11-26.db', 'nexo-2026-11-27.db', 'nexo-2026-11-25.db',
      'outro.txt', 'nexo-2026-11-28.db.tmp',
    ];
    expect(selectBackupsToDelete(nomes, 2)).toEqual(['nexo-2026-11-25.db', 'nexo-2026-11-20.db']);
  });

  it('usa o dia do fuso configurado, não o do UTC', () => {
    expect(localDate(new Date('2026-11-28T02:30:00.000Z'), 'America/Sao_Paulo')).toBe('2026-11-27');
  });

  it('cria uma cópia consistente por dia e apaga as mais antigas', () => {
    const { db, registry, ctx } = setup();
    applyOps(db, registry, ctx, [op('tasks', task())]);
    const dir = tmp();
    for (const d of ['2026-11-20', '2026-11-21', '2026-11-22']) writeFileSync(join(dir, `nexo-${d}.db`), 'x');
    const agora = new Date('2026-11-28T15:00:00.000Z');

    const r1 = runBackup(db, dir, 3, agora, 'America/Sao_Paulo');
    expect(r1.created).toBe('nexo-2026-11-28.db');
    expect(r1.deleted).toEqual(['nexo-2026-11-20.db']);
    expect(runBackup(db, dir, 3, agora, 'America/Sao_Paulo').created).toBeNull(); // já tem o de hoje
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);

    const copia = openDatabase(join(dir, 'nexo-2026-11-28.db'));
    expect((copia.prepare('SELECT COUNT(*) AS n FROM tasks').get() as { n: number }).n).toBe(1);
    copia.close();
  });
});

describe('formatos e ids', () => {
  it('uuidV5 bate com o vetor de teste conhecido (RFC 4122 / Python)', () => {
    expect(uuidV5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
    expect(uuidV5('a')).toBe(uuidV5('a'));
    expect(uuidV5('a')).not.toBe(uuidV5('b'));
    expect(isUuid(uuidV5('a'))).toBe(true);
  });

  it('valida UUID, data e data/hora de verdade', () => {
    expect(isUuid('018f0000-0000-7000-8000-00000000000a')).toBe(true);
    expect(isUuid('nao-e-uuid')).toBe(false);
    expect(isIsoDatetime('2026-11-28T12:00:00.000Z')).toBe(true);
    expect(isIsoDatetime('2026-11-28T12:00:00Z')).toBe(false); // sem milissegundos
    expect(isIsoDatetime('2026-13-28T12:00:00.000Z')).toBe(false);
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('28/11/2026')).toBe(false);
  });
});
