import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from './sync/memory-storage.ts';
import { createSyncStore } from './sync/store.ts';
import { LoginError, getRecordContext, getToken, getUser, guessDeviceName, login, logout } from './session.ts';

const fakeFetch = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const newStore = () => createSyncStore(createMemoryStorage());
const OK = { token: 'tok', expires_at: '2027-01-01T00:00:00.000Z', user: { id: 'u1', email: 'a@b.co' } };

describe('sessão', () => {
  it('login guarda token e usuário; o id do aparelho é estável', async () => {
    const store = newStore();
    const user = await login(store, 'a@b.co', 'senha', 'Notebook', fakeFetch(200, OK));
    expect(user.email).toBe('a@b.co');
    expect(await getToken(store)).toBe('tok');
    const ctx = await getRecordContext(store);
    expect(ctx.userId).toBe('u1');
    expect((await getRecordContext(store)).deviceId).toBe(ctx.deviceId);
  });

  it('traduz os erros do servidor para mensagens claras', async () => {
    const store = newStore();
    const run = async (f: typeof fetch) => {
      try {
        await login(store, 'a@b.co', 'x', 'N', f);
      } catch (e) {
        return e instanceof LoginError ? e.message : 'outro erro';
      }
      return 'sem erro';
    };
    expect(await run(fakeFetch(401, { error: 'invalid_credentials' }))).toBe('E-mail ou senha incorretos.');
    expect(await run(fakeFetch(429, { message: 'Muitas tentativas. Tente de novo em 15 min.' }))).toMatch(/15 min/);
    expect(await run((async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch)).toMatch(/servidor/);
    expect(await getToken(store)).toBeNull();
  });

  it('sair encerra a sessão mas não apaga os dados do aparelho', async () => {
    const store = newStore();
    await login(store, 'a@b.co', 'senha', 'N', fakeFetch(200, OK));
    await store.write([{ table: 'tasks', record: { id: 't', user_id: 'u1', created_at: 'x', updated_at: 'x', deleted_at: null, device_id: 'd' } }]);
    await logout(store, fakeFetch(200, { ok: true }));
    expect(await getToken(store)).toBeNull();
    expect(await getUser(store)).toBeNull();
    expect(await store.get('tasks', 't')).toBeDefined();
    expect((await store.stats()).pending).toBe(1);
  });

  it('adivinha um nome de aparelho', () => {
    expect(guessDeviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe('iPhone');
    expect(guessDeviceName('Mozilla/5.0 (Linux; Android 14)')).toBe('Celular Android');
    expect(guessDeviceName('Mozilla/5.0 (Windows NT 10.0; Win64)')).toBe('Notebook Windows');
  });
});
