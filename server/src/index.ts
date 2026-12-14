import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { countUsers } from './auth.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db.ts';
import { startJobs } from './jobs.ts';
import { runMigrations } from './migrate.ts';
import { loadRegistry } from './sync/registry.ts';

try {
  process.loadEnvFile('.env');
} catch {
  /* sem .env: valem os padrões */
}

const cfg = loadConfig();
const db = openDatabase(cfg.databasePath);
const applied = runMigrations(db, fileURLToPath(new URL('../migrations', import.meta.url)));
if (applied.length > 0) console.log(`Migrations aplicadas: ${applied.join(', ')}`);
const registry = loadRegistry(db);
if (countUsers(db) === 0) console.warn('Nenhum usuário cadastrado ainda. Rode: npm run create-user');

const app = createApp({ db, registry, cfg });
const stopJobs = startJobs(db, cfg);
const server = serve({ fetch: app.fetch, port: cfg.port, hostname: cfg.host }, (info) => {
  console.log(`NEXO em http://${cfg.host}:${info.port}  (banco: ${cfg.databasePath})`);
});

function shutdown(signal: string): void {
  console.log(`\n${signal} recebido. Encerrando...`);
  stopJobs();
  server.close(() => {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      /* ignora */
    }
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
