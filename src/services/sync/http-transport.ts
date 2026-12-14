import { TransportError } from './wire.ts';
import type { PullResponse, PushOpWire, PushResponse, Transport } from './wire.ts';

/** Fala com o servidor do próprio NEXO (mesma origem do app). */
export function createHttpTransport(baseUrl = ''): Transport {
  async function request<T>(method: 'GET' | 'POST', path: string, token: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new TransportError('network', 'Sem conexão com o servidor.');
    }
    if (res.status === 401) throw new TransportError('auth', 'Sessão expirada. Entre de novo.', 401);
    // 502/503/504: o proxy (Tailscale) está de pé, mas o servidor do NEXO está desligado. Não é erro: é offline.
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new TransportError('network', 'O servidor está desligado.', res.status);
    }
    const text = await res.text();
    let json: { message?: string } | null = null;
    try {
      json = text ? (JSON.parse(text) as { message?: string }) : null;
    } catch {
      /* resposta que não é JSON */
    }
    if (!res.ok) {
      throw new TransportError(res.status >= 500 ? 'server' : 'client', json?.message ?? `O servidor respondeu com erro ${res.status}.`, res.status);
    }
    return json as T;
  }

  return {
    push: (token: string, ops: PushOpWire[]) => request<PushResponse>('POST', '/api/sync/push', token, { ops }),
    pull: (token: string, since: number, limit: number) =>
      request<PullResponse>('GET', `/api/sync/pull?since=${since}&limit=${limit}`, token),
  };
}
