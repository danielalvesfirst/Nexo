import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { stmt, transaction } from './db.ts';
import type { SqlDb } from './db.ts';

export interface Auth {
  userId: string;
  deviceId: string;
  sessionId: string;
}
export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
}

const DAY_MS = 86_400_000;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function countUsers(db: SqlDb): number {
  return Number((stmt(db, 'SELECT COUNT(*) AS n FROM users').get() as { n: number }).n);
}
export function getFirstUser(db: SqlDb): UserRow | undefined {
  return stmt(db, 'SELECT id, email, password_hash FROM users LIMIT 1').get() as UserRow | undefined;
}
export function findUserByEmail(db: SqlDb, email: string): UserRow | undefined {
  return stmt(db, 'SELECT id, email, password_hash FROM users WHERE email = ?').get(email.trim()) as UserRow | undefined;
}

/** Cria o usuário e o contador de sync juntos. O banco só aceita um usuário. */
export function createUser(db: SqlDb, p: { email: string; passwordHash: string; now: string }): string {
  const id = randomUUID();
  transaction(db, () => {
    stmt(db, 'INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)').run(
      id,
      p.email.trim(),
      p.passwordHash,
      p.now,
    );
    stmt(db, 'INSERT INTO sync_state (user_id, last_seq) VALUES (?, 0)').run(id);
  });
  return id;
}

export function setPasswordHash(db: SqlDb, userId: string, passwordHash: string): void {
  stmt(db, 'UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, userId);
}

/** O token só existe em memória e no aparelho; no banco fica apenas o SHA-256 dele. */
export function createSession(
  db: SqlDb,
  p: { userId: string; deviceId: string; deviceName: string; ttlDays: number; now: Date },
): { token: string; expiresAt: string } {
  const token = randomBytes(32).toString('base64url');
  const now = p.now.toISOString();
  const expiresAt = new Date(p.now.getTime() + p.ttlDays * DAY_MS).toISOString();
  transaction(db, () => {
    stmt(
      db,
      `INSERT INTO devices (id, user_id, name, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, last_seen_at = excluded.last_seen_at
       WHERE devices.user_id = excluded.user_id`,
    ).run(p.deviceId, p.userId, p.deviceName, now, now);
    stmt(
      db,
      `INSERT INTO sessions (id, user_id, device_id, token_hash, created_at, last_used_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(randomUUID(), p.userId, p.deviceId, hashToken(token), now, now, expiresAt);
  });
  return { token, expiresAt };
}

/** Valida o token. Quem usa o app tem a validade renovada (no máximo uma gravação a cada 5 min). */
export function authenticate(db: SqlDb, token: string, now: Date, ttlDays: number): Auth | null {
  const row = stmt(
    db,
    'SELECT id, user_id, device_id, expires_at, last_used_at FROM sessions WHERE token_hash = ? AND revoked_at IS NULL',
  ).get(hashToken(token)) as
    | { id: string; user_id: string; device_id: string; expires_at: string; last_used_at: string }
    | undefined;
  if (!row) return null;
  const nowIso = now.toISOString();
  if (row.expires_at <= nowIso) return null;
  if (Date.parse(row.last_used_at) < now.getTime() - 5 * 60_000) {
    const expiresAt = new Date(now.getTime() + ttlDays * DAY_MS).toISOString();
    stmt(db, 'UPDATE sessions SET last_used_at = ?, expires_at = ? WHERE id = ?').run(nowIso, expiresAt, row.id);
    stmt(db, 'UPDATE devices SET last_seen_at = ? WHERE id = ?').run(nowIso, row.device_id);
  }
  return { userId: row.user_id, deviceId: row.device_id, sessionId: row.id };
}

export function revokeSession(db: SqlDb, sessionId: string, now: Date): void {
  stmt(db, 'UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now.toISOString(), sessionId);
}
export function revokeAllSessions(db: SqlDb, userId: string, now: Date): void {
  stmt(db, 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now.toISOString(), userId);
}

/** Trava tentativas de login por e-mail: `max` erros a cada `windowMs`. Fica só em memória. */
export function createLoginLimiter(max = 5, windowMs = 15 * 60_000, clock: () => number = Date.now) {
  const fails = new Map<string, { n: number; since: number }>();
  return {
    /** Segundos até poder tentar de novo (0 = liberado). */
    check(key: string): number {
      const f = fails.get(key);
      if (!f) return 0;
      if (clock() - f.since > windowMs) {
        fails.delete(key);
        return 0;
      }
      return f.n >= max ? Math.ceil((f.since + windowMs - clock()) / 1000) : 0;
    },
    fail(key: string): void {
      const f = fails.get(key);
      if (!f || clock() - f.since > windowMs) fails.set(key, { n: 1, since: clock() });
      else f.n += 1;
    },
    reset(key: string): void {
      fails.delete(key);
    },
  };
}
