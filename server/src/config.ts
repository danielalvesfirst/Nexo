export interface Config {
  port: number;
  host: string;
  databasePath: string;
  backupDir: string;
  backupKeep: number;
  staticDir: string;
  sessionDays: number;
  timezone: string;
  logRequests: boolean;
}

type Env = Record<string, string | undefined>;

function int(env: Env, key: string, def: number, min: number, max: number): number {
  const raw = env[key]?.trim();
  if (!raw) return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`Configuração inválida: ${key}="${raw}" (esperado um inteiro entre ${min} e ${max}).`);
  }
  return n;
}

export function loadConfig(env: Env = process.env): Config {
  const str = (key: string, def: string) => env[key]?.trim() || def;
  const timezone = str('APP_TIMEZONE', 'America/Sao_Paulo');
  try {
    new Intl.DateTimeFormat('sv-SE', { timeZone: timezone });
  } catch {
    throw new Error(`Configuração inválida: APP_TIMEZONE="${timezone}".`);
  }
  return {
    port: int(env, 'PORT', 3000, 1, 65535),
    host: str('HOST', '127.0.0.1'),
    databasePath: str('DATABASE_PATH', './data/nexo.db'),
    backupDir: str('BACKUP_DIR', './data/backups'),
    backupKeep: int(env, 'BACKUP_KEEP', 7, 1, 365),
    staticDir: str('STATIC_DIR', './dist'),
    sessionDays: int(env, 'SESSION_DAYS', 180, 1, 3650),
    timezone,
    logRequests: str('LOG_REQUESTS', 'true') !== 'false',
  };
}
