import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { signOut } from '../app/session-store.ts';
import { useSession, useSyncStatus } from '../app/hooks.ts';
import { SyncGlyph, syncLabel } from '../components/SyncGlyph.tsx';
import { ThemeSwitch } from '../components/ThemeSwitch.tsx';
import { Button, Row, Section } from '../components/ui.tsx';
import { store, syncService } from '../lib/app.ts';
import { BackupSection } from '../modules/backup/ui/BackupSection.tsx';
import { NoticePermission } from '../modules/reminders/ui/NoticePermission.tsx';
import { formatDateTime } from '../lib/format.ts';
import { getDeviceId } from '../services/session.ts';

function useDeviceInfo() {
  const [info, setInfo] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    void (async () => {
      setInfo({ id: await getDeviceId(store), name: (await store.getMeta<string>('device_name')) ?? 'Este aparelho' });
    })();
  }, []);
  return info;
}

function useStoragePersisted(): boolean | null {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted);
  }, []);
  return persisted;
}

export function SettingsPage() {
  const status = useSyncStatus();
  const session = useSession();
  const device = useDeviceInfo();
  const persisted = useStoragePersisted();
  const failed = useLiveQuery(() => store.failedOps(), [], []);

  async function retry() {
    await store.retryFailed();
    await syncService.syncNow();
  }

  return (
    <>
      <h1 className="text-4xl">Configurações</h1>

      <div className="mt-10">
        <Section title="Sincronização">
          <div className="flex items-center gap-3 pb-3">
            <SyncGlyph state={status.state} size={36} />
            <p className="text-lg font-semibold">{syncLabel(status)}</p>
          </div>
          <dl className="border-t border-line">
            <Row label="Última sincronização">{status.lastSyncAt ? formatDateTime(status.lastSyncAt) : 'Ainda não sincronizou'}</Row>
            <Row label="Alterações a enviar">{status.pending}</Row>
            <Row label="Alterações recusadas">{status.failed}</Row>
          </dl>
          {status.state !== 'synced' && status.lastError && (
            <p className="mt-3 text-sm text-bad" role="alert">
              {status.lastError}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => void syncService.syncNow()} disabled={status.state === 'syncing'}>
              Sincronizar agora
            </Button>
            {status.failed > 0 && (
              <Button variant="outline" onClick={() => void retry()}>
                Tentar de novo as recusadas
              </Button>
            )}
          </div>
          {failed.length > 0 && (
            <ul className="mt-5 border-t border-line">
              {failed.map((entry) => (
                <li key={entry.seq} className="border-b border-line py-3 text-sm">
                  <p className="font-semibold">
                    {entry.table}: {String(entry.record.title ?? entry.record.name ?? entry.record_id)}
                  </p>
                  <p className="mt-0.5 text-bad">{entry.error}</p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <BackupSection />

        <Section title="Avisos">
          <p className="mb-3 text-ink-2">Os avisos de tarefas e eventos aparecem dentro do NEXO enquanto ele estiver aberto, no notebook ou no celular. Com a permissão abaixo, também aparecem como aviso do sistema quando o app está em segundo plano.</p>
          <NoticePermission />
        </Section>

        <Section title="Aparência">
          <ThemeSwitch />
        </Section>

        <Section title="Este aparelho">
          <dl className="border-t border-line">
            <Row label="Nome">{device?.name ?? '…'}</Row>
            <Row label="Identificador">
              <code className="text-sm">{device ? device.id.slice(0, 8) : '…'}</code>
            </Row>
            <Row label="Dados protegidos contra limpeza automática">
              {persisted === null ? '…' : persisted ? 'Sim' : 'Não garantido'}
            </Row>
          </dl>
          {persisted === false && (
            <p className="mt-3 text-sm text-ink-2">
              O navegador pode apagar os dados do app se faltar espaço. No celular, instale o NEXO na tela inicial para reduzir esse risco.
            </p>
          )}
        </Section>

        <Section title="Conta">
          <dl className="border-t border-line">
            <Row label="E-mail">{session.user?.email}</Row>
          </dl>
          <div className="mt-4">
            <Button variant="danger" onClick={() => void signOut()}>
              Sair deste aparelho
            </Button>
            <p className="mt-3 text-sm text-ink-2">Seus dados continuam guardados aqui. Para sincronizar de novo, entre outra vez.</p>
          </div>
        </Section>
      </div>
    </>
  );
}
