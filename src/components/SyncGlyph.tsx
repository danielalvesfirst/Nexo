import type { SyncState, SyncStatus } from '../services/sync/engine.ts';

const TONE: Record<SyncState, string> = {
  synced: 'var(--ok)',
  syncing: 'var(--ink)',
  offline: 'var(--ink-3)',
  pending: 'var(--warn)',
  error: 'var(--bad)',
  auth: 'var(--warn)',
};

/** Dois pontos ligados por um traço: o traço corre ao sincronizar, fica pontilhado offline e se parte no erro. */
export function SyncGlyph({ state, size = 30 }: { state: SyncState; size?: number }) {
  const color = TONE[state];
  const leftFilled = state === 'synced' || state === 'syncing' || state === 'pending';
  const rightFilled = state === 'synced' || state === 'syncing';
  const dash = state === 'synced' ? undefined : state === 'offline' ? '1.5 5' : '3 3';
  return (
    <svg
      width={size}
      height={size * 0.43}
      viewBox="0 0 28 12"
      fill="none"
      aria-hidden="true"
      className={state === 'syncing' ? 'nexo-flow shrink-0' : 'shrink-0'}
    >
      <line x1="6" y1="6" x2="22" y2="6" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeDasharray={dash} />
      {state === 'error' && <path d="M12.5 3l3 6M15.5 3l-3 6" stroke={color} strokeWidth="1.6" strokeLinecap="round" />}
      <circle cx="5" cy="6" r="3.6" fill={leftFilled ? color : 'var(--paper)'} stroke={color} strokeWidth="1.6" />
      <circle cx="23" cy="6" r="3.6" fill={rightFilled ? color : 'var(--paper)'} stroke={color} strokeWidth="1.6" />
    </svg>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function syncLabel(s: SyncStatus): string {
  switch (s.state) {
    case 'synced':
      return 'Sincronizado';
    case 'syncing':
      return 'Sincronizando…';
    case 'offline':
      return s.pending > 0 ? `Offline, ${plural(s.pending, 'alteração guardada', 'alterações guardadas')}` : 'Offline';
    case 'pending':
      return plural(s.pending, 'alteração pendente', 'alterações pendentes');
    case 'error':
      return s.failed > 0 ? plural(s.failed, 'alteração recusada', 'alterações recusadas') : 'Erro ao sincronizar';
    case 'auth':
      return 'Entre de novo para sincronizar';
  }
}
