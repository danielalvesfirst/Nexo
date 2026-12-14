import { useSyncStatus } from '../app/hooks.ts';
import { syncService } from '../lib/app.ts';
import { formatDateTime } from '../lib/format.ts';
import { SyncGlyph, syncLabel } from './SyncGlyph.tsx';

/** O indicador de sincronização: mostra o estado e, ao clicar, sincroniza agora. */
export function SyncStatusButton({ compact = false }: { compact?: boolean }) {
  const status = useSyncStatus();
  const label = syncLabel(status);
  const hint = status.lastSyncAt
    ? `${label}. Última sincronização: ${formatDateTime(status.lastSyncAt)}. Clique para sincronizar agora.`
    : `${label}. Clique para sincronizar agora.`;
  return (
    <button
      type="button"
      onClick={() => void syncService.syncNow()}
      disabled={status.state === 'syncing'}
      title={hint}
      className="flex min-h-11 items-center gap-2.5 rounded-md px-2 text-left hover:bg-sunk"
    >
      <SyncGlyph state={status.state} />
      {!compact && (
        <span className="text-sm text-ink-2" aria-hidden="true">
          {label}
        </span>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {label}
      </span>
    </button>
  );
}
