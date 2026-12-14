import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Button, Section } from '../../../components/ui.tsx';
import { store } from '../../../lib/app.ts';
import { dateInZone, nowIso } from '../../../lib/time.ts';
import { getUser } from '../../../services/session.ts';
import { BackupError } from '../domain.ts';
import { exportBackup, importBackup } from '../service.ts';
import type { ImportSummary } from '../service.ts';

function download(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function BackupSection() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string; details?: string[] } | null>(null);

  async function onExport() {
    setBusy(true);
    setMessage(null);
    try {
      const file = await exportBackup(store, nowIso());
      const total = Object.values(file.tables).reduce((n, rows) => n + rows.length, 0);
      download(`nexo-backup-${dateInZone()}.json`, file);
      setMessage({ kind: 'ok', text: `Backup gerado com ${total} registro${total === 1 ? '' : 's'}.` });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Não consegui gerar o backup.' });
    } finally {
      setBusy(false);
    }
  }

  async function onImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // permite escolher o mesmo arquivo de novo
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const user = await getUser(store);
      if (!user) throw new BackupError('Entre no app antes de importar.');
      const summary: ImportSummary = await importBackup(store, user.id, await file.text());
      const parts = [
        `${summary.imported} importado${summary.imported === 1 ? '' : 's'}`,
        `${summary.keptLocal} já estava${summary.keptLocal === 1 ? '' : 'm'} aqui em versão igual ou mais nova`,
      ];
      if (summary.invalid > 0) parts.push(`${summary.invalid} ignorado${summary.invalid === 1 ? '' : 's'} por estar${summary.invalid === 1 ? '' : 'em'} inválido${summary.invalid === 1 ? '' : 's'}`);
      const details = [
        ...summary.invalidSamples,
        ...summary.unknownTables.map((t) => `Tabela desconhecida, ignorada: ${t}`),
      ];
      setMessage({ kind: summary.invalid > 0 || summary.unknownTables.length > 0 ? 'error' : 'ok', text: `${parts.join('; ')}.`, details });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Não consegui importar o arquivo.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Seus dados">
      <p className="mb-4 text-ink-2">
        Tudo que está neste aparelho vira um arquivo seu, em JSON. Importar mescla: entra o que é novo ou mais recente, e nada é apagado.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" onClick={() => void onExport()} disabled={busy}>
          <Download size={18} aria-hidden="true" />
          Exportar tudo
        </Button>
        <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={busy}>
          <Upload size={18} aria-hidden="true" />
          Importar backup
        </Button>
        <input ref={fileInput} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} onChange={(e) => void onImport(e)} aria-label="Escolher arquivo de backup" />
      </div>
      {message && (
        <div className="mt-4 text-sm" role={message.kind === 'error' ? 'alert' : 'status'}>
          <p className={message.kind === 'error' ? 'text-bad' : 'text-ok'}>{message.text}</p>
          {message.details && message.details.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-ink-2">
              {message.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}
