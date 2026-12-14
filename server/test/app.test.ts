import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { createUser } from '../src/auth.ts';
import { loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { runMigrations } from '../src/migrate.ts';
import { hashPassword } from '../src/password.ts';
import { loadRegistry } from '../src/sync/registry.ts';
import { DEV_A, MIGRATIONS_DIR, task, uid } from './helpers.ts';

const EMAIL = 'daniel@exemplo.com';
const PASSWORD = 'uma-senha-bem-longa-123';
type Json = Record<string, any>;

// Testa a API inteira (Zod, rotas, sessão, argon2) sem abrir porta: o Hono atende app.request().
async function makeApp() {
  const db = openDatabase(':memory:');
  runMigrations(db, MIGRATIONS_DIR);
  createUser(db, { email: EMAIL, passwordHash: await hashPassword(PASSWORD), now: new Date().toISOString() });
  const cfg = loadConfig({ STATIC_DIR: './pasta-que-nao-existe', LOG_REQUESTS: 'false' });
  const app = createApp({ db, registry: loadRegistry(db), cfg });

  async function call(method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: (text ? JSON.parse(text) : null) as Json };
  }
  async function login(password = PASSWORD) {
    return call('POST', '/api/auth/login', { email: EMAIL, password, device_id: DEV_A, device_name: 'Notebook' });
  }
  return { call, login };
}

// Registros de teste com data de "um minuto atrás" (o servidor recusa datas no futuro).
const agora = () => new Date(Date.now() - 60_000).toISOString();
const recente = (over: Record<string, unknown> = {}) => task({ created_at: agora(), updated_at: agora(), ...over });
const operacao = (record: Record<string, unknown>) => ({ op_id: uid(), table: 'tasks', base_updated_at: null, record });

describe('API', () => {
  let t: Awaited<ReturnType<typeof makeApp>>;
  beforeEach(async () => {
    t = await makeApp();
  });

  it('health é público', async () => {
    const r = await t.call('GET', '/api/health');
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
  });

  it('as rotas protegidas exigem token', async () => {
    expect((await t.call('GET', '/api/sync/pull')).status).toBe(401);
    expect((await t.call('POST', '/api/sync/push', { ops: [] })).status).toBe(401);
    expect((await t.call('GET', '/api/backup/export')).status).toBe(401);
    expect((await t.call('GET', '/api/sync/pull', undefined, 'token-inventado')).status).toBe(401);
  });

  it('login recusa a senha errada e aceita a certa; logout derruba o token', async () => {
    expect((await t.login('senha-errada-123')).status).toBe(401);
    const ok = await t.login();
    expect(ok.status).toBe(200);
    expect(ok.json.user.email).toBe(EMAIL);
    const token = ok.json.token as string;
    expect((await t.call('GET', '/api/auth/me', undefined, token)).status).toBe(200);
    expect((await t.call('POST', '/api/auth/logout', undefined, token)).status).toBe(200);
    expect((await t.call('GET', '/api/auth/me', undefined, token)).status).toBe(401);
  });

  it('bloqueia depois de várias senhas erradas, até a certa', async () => {
    for (let i = 0; i < 5; i++) expect((await t.login('senha-errada-123')).status).toBe(401);
    const bloqueado = await t.login();
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.json.retry_after).toBeGreaterThan(0);
  });

  it('push e pull de ponta a ponta, com reenvio e operação inválida', async () => {
    const token = (await t.login()).json.token as string;
    const boa = operacao(recente());
    const ruim = operacao(recente({ status: 'pendente' }));
    const push = await t.call('POST', '/api/sync/push', { ops: [boa, ruim] }, token);
    expect(push.status).toBe(200);
    expect(push.json.results.map((r: Json) => r.status)).toEqual(['applied', 'rejected']);
    expect(push.json.last_seq).toBe(1);

    const reenvio = await t.call('POST', '/api/sync/push', { ops: [boa] }, token);
    expect(reenvio.json.results[0].status).toBe('duplicate');

    const pull = await t.call('GET', '/api/sync/pull?since=0', undefined, token);
    expect(pull.status).toBe(200);
    expect(pull.json.changes).toHaveLength(1);
    expect(pull.json.changes[0].table).toBe('tasks');
    expect(pull.json.changes[0].record.id).toBe(boa.record.id);
    expect(pull.json.has_more).toBe(false);
    expect(pull.json.next_cursor).toBe(1);
  });

  it('o Zod recusa registro com formato errado e lote malformado', async () => {
    const token = (await t.login()).json.token as string;
    const dataRuim = operacao(recente({ due_date: '28/11/2026' }));
    const r = await t.call('POST', '/api/sync/push', { ops: [dataRuim] }, token);
    expect(r.json.results[0].status).toBe('rejected');
    expect(r.json.results[0].error).toMatch(/due_date/);
    expect((await t.call('POST', '/api/sync/push', { ops: 'x' }, token)).status).toBe(400);
    expect((await t.call('GET', '/api/sync/pull?limit=0', undefined, token)).status).toBe(400);
  });

  it('exporta o backup e importa em outro banco', async () => {
    const origem = await t.call('POST', '/api/sync/push', { ops: [operacao(recente())] }, (await t.login()).json.token);
    expect(origem.json.results[0].status).toBe('applied');
    const exportado = await t.call('GET', '/api/backup/export', undefined, (await t.login()).json.token);
    expect(exportado.status).toBe(200);
    expect(exportado.json.tables.tasks).toHaveLength(1);

    const outro = await makeApp();
    const tokenOutro = (await outro.login()).json.token as string;
    const importado = await outro.call('POST', '/api/backup/import', exportado.json, tokenOutro);
    expect(importado.status).toBe(200);
    expect(importado.json.applied).toBe(1);
    expect(importado.json.rejected).toBe(0);
    const pull = await outro.call('GET', '/api/sync/pull?since=0', undefined, tokenOutro);
    expect(pull.json.changes).toHaveLength(1);

    const invalido = await outro.call('POST', '/api/backup/import', { qualquer: 'coisa' }, tokenOutro);
    expect(invalido.status).toBe(400);
  });

  it('rota desconhecida da API devolve 404 em JSON', async () => {
    const r = await t.call('GET', '/api/nao-existe');
    expect(r.status).toBe(404);
    expect(r.json.error).toBe('not_found');
  });
});
