import { nowIso } from '../../lib/time.ts';
import type { SyncStore } from './store.ts';
import type { Settle } from './types.ts';
import { TransportError } from './wire.ts';
import type { PushOpWire, Transport } from './wire.ts';

export type SyncState = 'synced' | 'syncing' | 'offline' | 'pending' | 'error' | 'auth';

export interface SyncStatus {
  state: SyncState;
  /** Operações ainda por enviar. */
  pending: number;
  /** Operações que o servidor recusou (ficam na fila, visíveis, até serem tentadas de novo). */
  failed: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface SyncEngine {
  /** Um ciclo completo: envia a fila, depois busca as novidades. Chamadas simultâneas se fundem. */
  syncOnce(): Promise<SyncStatus>;
  getStatus(): SyncStatus;
  subscribe(listener: () => void): () => void;
}

export interface EngineDeps {
  store: SyncStore;
  transport: Transport;
  getToken: () => Promise<string | null>;
  now?: () => string;
  batchSize?: number;
  pageSize?: number;
}

const MAX_RERUNS = 5;

export function createSyncEngine(deps: EngineDeps): SyncEngine {
  const { store, transport } = deps;
  const now = deps.now ?? nowIso;
  const batchSize = deps.batchSize ?? 100;
  const pageSize = deps.pageSize ?? 500;

  let status: SyncStatus = { state: 'pending', pending: 0, failed: 0, lastSyncAt: null, lastError: null };
  const listeners = new Set<() => void>();
  let running: Promise<SyncStatus> | null = null;
  let rerun = false;

  const update = (patch: Partial<SyncStatus>) => {
    status = { ...status, ...patch };
    listeners.forEach((l) => l());
  };
  const refreshCounts = async () => {
    const s = await store.stats();
    update({ pending: s.pending, failed: s.failed });
    return s;
  };

  async function pushAll(token: string): Promise<void> {
    for (;;) {
      const batch = await store.pendingOps(batchSize);
      if (batch.length === 0) return;
      const ops: PushOpWire[] = batch.map((e) => ({
        op_id: e.op_id, table: e.table, base_updated_at: e.base_updated_at, record: e.record,
      }));
      store.freeze(batch.map((e) => e.seq)); // continua congelado até a resposta ser gravada
      try {
        const response = await transport.push(token, ops);
        const byId = new Map(response.results.map((r) => [r.op_id, r] as const));
        const settles: Settle[] = [];
        for (const entry of batch) {
          const r = byId.get(entry.op_id);
          if (!r) continue;
          settles.push(
            r.status === 'rejected'
              ? { seq: entry.seq, outcome: 'failed', error: r.error ?? 'Recusado pelo servidor.' }
              : { seq: entry.seq, outcome: r.status },
          );
        }
        if (settles.length === 0) throw new Error('O servidor respondeu sem resultado para as operações enviadas.');
        await store.settleOps(settles);
      } finally {
        store.unfreeze();
      }
    }
  }

  async function pullAll(token: string): Promise<void> {
    let cursor = (await store.getMeta<number>('cursor')) ?? 0;
    for (;;) {
      const page = await transport.pull(token, cursor, pageSize);
      if (page.last_seq < cursor) {
        // O servidor voltou de um backup mais antigo do que este aparelho: ele perdeu dados que este aparelho tem.
        await store.setMeta('cursor', 0);
        await store.requeueAll();
        cursor = 0;
        await pushAll(token);
        continue;
      }
      await store.applyPulled(page.changes, page.next_cursor);
      cursor = page.next_cursor;
      if (!page.has_more) return;
    }
  }

  async function cycle(): Promise<void> {
    const token = await deps.getToken();
    if (!token) {
      await refreshCounts();
      update({ state: 'auth', lastError: null });
      return;
    }
    update({ state: 'syncing' });
    try {
      await pushAll(token);
      await pullAll(token);
      const s = await refreshCounts();
      update({
        state: s.failed > 0 ? 'error' : s.pending > 0 ? 'pending' : 'synced',
        lastSyncAt: now(),
        lastError: s.failed > 0 ? `${s.failed} alteração(ões) recusada(s) pelo servidor.` : null,
      });
    } catch (err) {
      await refreshCounts();
      if (err instanceof TransportError && err.kind === 'network') update({ state: 'offline', lastError: null });
      else if (err instanceof TransportError && err.kind === 'auth') update({ state: 'auth', lastError: err.message });
      else update({ state: 'error', lastError: err instanceof Error ? err.message : String(err) });
    }
  }

  function syncOnce(): Promise<SyncStatus> {
    if (running) {
      rerun = true; // algo mudou durante o ciclo: roda mais um quando este terminar
      return running;
    }
    running = (async () => {
      try {
        for (let i = 0; i < MAX_RERUNS; i++) {
          rerun = false;
          await cycle();
          if (!rerun || (status.state !== 'synced' && status.state !== 'pending')) break;
        }
        return status;
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return {
    syncOnce,
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
