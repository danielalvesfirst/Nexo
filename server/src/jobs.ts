import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { SqlDb } from './db.ts';

const BACKUP_FILE = /^nexo-\d{4}-\d{2}-\d{2}\.db$/;

/** Data AAAA-MM-DD no fuso do app (o dia do usuário, não o do UTC). */
export function localDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Dos arquivos nexo-AAAA-MM-DD.db, devolve os que passam dos `keep` mais recentes. Ignora o resto. */
export function selectBackupsToDelete(names: string[], keep: number): string[] {
  return names.filter((n) => BACKUP_FILE.test(n)).sort().reverse().slice(keep);
}

/**
 * Um backup por dia, feito com VACUUM INTO (cópia consistente mesmo com o servidor em uso, ao
 * contrário de copiar o arquivo no modo WAL). Grava num .tmp e só então renomeia.
 */
export function runBackup(
  db: SqlDb,
  dir: string,
  keep: number,
  now: Date,
  timeZone: string,
): { created: string | null; deleted: string[] } {
  mkdirSync(dir, { recursive: true });
  const name = `nexo-${localDate(now, timeZone)}.db`;
  const target = join(dir, name);
  let created: string | null = null;
  if (!existsSync(target)) {
    const tmp = `${target}.tmp`;
    rmSync(tmp, { force: true });
    db.prepare('VACUUM INTO ?').run(tmp);
    renameSync(tmp, target);
    created = name;
  }
  const deleted = selectBackupsToDelete(readdirSync(dir), keep);
  for (const n of deleted) rmSync(join(dir, n), { force: true });
  return { created, deleted };
}

/** Limpeza: operações aplicadas há mais de 90 dias e sessões vencidas/revogadas há mais de 30. */
export function pruneOld(db: SqlDb, now: Date): void {
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  db.prepare('DELETE FROM applied_ops WHERE applied_at < ?').run(before(90));
  db.prepare('DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)').run(
    before(30),
    before(30),
  );
}

/** Roda ao iniciar e a cada hora; o backup só é feito se ainda não existir o de hoje. */
export function startJobs(db: SqlDb, cfg: { backupDir: string; backupKeep: number; timezone: string }): () => void {
  const tick = () => {
    try {
      const r = runBackup(db, cfg.backupDir, cfg.backupKeep, new Date(), cfg.timezone);
      if (r.created) console.log(`Backup criado: ${r.created}${r.deleted.length ? ` (removidos: ${r.deleted.join(', ')})` : ''}`);
      pruneOld(db, new Date());
    } catch (err) {
      console.error('Falha na rotina diária (backup/limpeza):', err);
    }
  };
  setTimeout(tick, 2_000).unref();
  const timer = setInterval(tick, 60 * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
