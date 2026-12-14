import type { SyncEngine, SyncStatus } from './engine.ts';

/** Espera entre tentativas depois de falhas seguidas: 5 s, 10 s, 20 s... até 5 min. */
export function backoffDelay(failures: number): number {
  return Math.min(5 * 60_000, 5_000 * 2 ** Math.max(0, failures - 1));
}

export interface SyncService {
  start(): void;
  stop(): void;
  syncNow(): Promise<SyncStatus>;
  /** Avisa que houve escrita local: sincroniza logo em seguida (junta várias escritas seguidas). */
  notifyWrite(): void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): SyncStatus;
}

/** Cola o motor ao navegador: sincroniza ao abrir, ao voltar a conexão, ao voltar para a aba e a cada 3 minutos. */
export function createSyncService(engine: SyncEngine): SyncService {
  let started = false;
  let failures = 0;
  let writeTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;

  async function syncNow(): Promise<SyncStatus> {
    clearTimeout(retryTimer);
    const status = await engine.syncOnce();
    // Só vale tentar sozinho de novo se foi falta de conexão ou falha do servidor.
    // Operação recusada não melhora sozinha, e sessão expirada pede login.
    if (status.state === 'offline' || (status.state === 'error' && status.failed === 0)) {
      failures += 1;
      retryTimer = setTimeout(() => void syncNow(), backoffDelay(failures));
    } else {
      failures = 0;
    }
    return status;
  }

  const onOnline = () => void syncNow();
  const onVisible = () => {
    if (document.visibilityState === 'visible') void syncNow();
  };

  return {
    start() {
      if (started) return;
      started = true;
      void syncNow();
      window.addEventListener('online', onOnline);
      document.addEventListener('visibilitychange', onVisible);
      interval = setInterval(() => void syncNow(), 3 * 60_000);
    },
    stop() {
      if (!started) return;
      started = false;
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(interval);
      clearTimeout(writeTimer);
      clearTimeout(retryTimer);
    },
    syncNow,
    notifyWrite() {
      if (!started) return;
      clearTimeout(writeTimer);
      writeTimer = setTimeout(() => void syncNow(), 1_500);
    },
    subscribe: engine.subscribe,
    getSnapshot: engine.getStatus,
  };
}
