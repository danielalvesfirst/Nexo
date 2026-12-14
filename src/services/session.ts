import { uuidV7 } from '../lib/ids.ts';
import type { RecordContext } from '../lib/records.ts';
import { nowIso } from '../lib/time.ts';
import type { SyncStore } from './sync/store.ts';

export interface SessionUser {
  id: string;
  email: string;
}

export class LoginError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LoginError';
  }
}

/** Identifica este aparelho nos registros ("editado por"). Nasce na primeira vez e nunca muda. */
export async function getDeviceId(store: SyncStore): Promise<string> {
  const existing = await store.getMeta<string>('device_id');
  if (existing) return existing;
  const id = uuidV7();
  await store.setMeta('device_id', id);
  return id;
}

export function guessDeviceName(userAgent: string): string {
  if (/iPhone/.test(userAgent)) return 'iPhone';
  if (/iPad/.test(userAgent)) return 'iPad';
  if (/Android/.test(userAgent)) return 'Celular Android';
  if (/Windows/.test(userAgent)) return 'Notebook Windows';
  if (/Macintosh|Mac OS/.test(userAgent)) return 'Mac';
  if (/Linux/.test(userAgent)) return 'Notebook Linux';
  return 'Este aparelho';
}

export async function getToken(store: SyncStore): Promise<string | null> {
  return (await store.getMeta<string | null>('token')) ?? null;
}
export async function getUser(store: SyncStore): Promise<SessionUser | null> {
  return (await store.getMeta<SessionUser | null>('user')) ?? null;
}

interface LoginBody {
  token?: string;
  expires_at?: string;
  user?: SessionUser;
  message?: string;
}

export async function login(
  store: SyncStore,
  email: string,
  password: string,
  deviceName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SessionUser> {
  const deviceId = await getDeviceId(store);
  let res: Response;
  try {
    res = await fetchImpl('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, device_id: deviceId, device_name: deviceName }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new LoginError('Não consegui falar com o servidor. Confira se ele está ligado e se este aparelho está na sua rede Tailscale.');
  }
  const body = (await res.json().catch(() => null)) as LoginBody | null;
  if (!res.ok || !body?.token || !body.user) {
    if (res.status === 401) throw new LoginError('E-mail ou senha incorretos.');
    if (res.status === 429) throw new LoginError(body?.message ?? 'Muitas tentativas. Espere alguns minutos.');
    throw new LoginError(body?.message ?? `O servidor respondeu com erro (${res.status}).`);
  }
  await store.setMeta('token', body.token);
  await store.setMeta('token_expires_at', body.expires_at ?? null);
  await store.setMeta('user', body.user);
  await store.setMeta('device_name', deviceName);
  return body.user;
}

/** Sair NÃO apaga os dados do aparelho: só encerra a sessão. */
export async function logout(store: SyncStore, fetchImpl: typeof fetch = fetch): Promise<void> {
  const token = await getToken(store);
  if (token) {
    try {
      await fetchImpl('/api/auth/logout', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      /* sem rede: a sessão some deste aparelho do mesmo jeito */
    }
  }
  await store.setMeta('token', null);
  await store.setMeta('user', null);
}

/** Quem está escrevendo agora: usado para carimbar os registros novos e editados. */
export async function getRecordContext(store: SyncStore): Promise<RecordContext> {
  const user = await getUser(store);
  if (!user) throw new Error('Entre no app para criar ou editar registros.');
  return { userId: user.id, deviceId: await getDeviceId(store), now: nowIso, newId: uuidV7 };
}
