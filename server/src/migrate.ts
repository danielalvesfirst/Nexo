import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { transaction } from './db.ts';
import type { SqlDb } from './db.ts';

/**
 * Aplica, em ordem, os arquivos NNN_nome.sql ainda não aplicados. Cada migration roda numa
 * transação (tudo ou nada). Uma migration já aplicada nunca pode ser editada: crie uma nova.
 * Devolve os nomes aplicados agora.
 */
export function runMigrations(db: SqlDb, dir: string): string[] {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL
     ) STRICT`,
  );
  const applied = new Map(
    (db.prepare('SELECT name, checksum FROM schema_migrations').all() as { name: string; checksum: string }[]).map(
      (r) => [r.name, r.checksum] as const,
    ),
  );
  const done: string[] = [];
  for (const file of readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort()) {
    const sql = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const previous = applied.get(file);
    if (previous !== undefined) {
      if (previous !== checksum) {
        throw new Error(`A migration ${file} já foi aplicada e foi alterada depois. Crie uma nova migration em vez de editar a antiga.`);
      }
      continue;
    }
    transaction(db, () => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name, checksum, applied_at) VALUES (?, ?, ?)').run(
        file,
        checksum,
        new Date().toISOString(),
      );
    });
    done.push(file);
  }
  return done;
}
