import { existsSync } from 'node:fs';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { logger } from 'hono/logger';
import { authenticate, createLoginLimiter, createSession, findUserByEmail, revokeSession } from './auth.ts';
import type { Auth } from './auth.ts';
import type { Config } from './config.ts';
import { stmt } from './db.ts';
import type { SqlDb } from './db.ts';
import { nowIso } from './lib/formats.ts';
import { dummyHash, verifyPassword } from './password.ts';
import { applyOps } from './sync/apply.ts';
import { lastSeq, pullChanges } from './sync/pull.ts';
import type { Registry } from './sync/registry.ts';
import { exportAll, importData } from './sync/transfer.ts';
import {
  importBodySchema, issueMessage, loginBodySchema, makeValidator, pullQuerySchema, pushBodySchema,
} from './sync/validation.ts';

type Env = { Variables: { auth: Auth } };
const MB = 1024 * 1024;

export interface AppDeps {
  db: SqlDb;
  registry: Registry;
  cfg: Config;
}

function fail(
  c: Context,
  status: 400 | 401 | 404 | 413 | 429,
  error: string,
  message: string,
  extra: Record<string, unknown> = {},
) {
  return c.json({ error, message, ...extra }, status);
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

export function createApp({ db, registry, cfg }: AppDeps) {
  const validate = makeValidator(registry);
  const limiter = createLoginLimiter();
  const app = new Hono<Env>();

  if (cfg.logRequests) app.use('*', logger());
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'no-referrer');
    if (c.req.path.startsWith('/api/')) c.header('Cache-Control', 'no-store');
  });

  const api = new Hono<Env>();

  const requireAuth: MiddlewareHandler<Env> = async (c, next) => {
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '');
    const auth = match ? authenticate(db, match[1], new Date(), cfg.sessionDays) : null;
    if (!auth) return fail(c, 401, 'unauthorized', 'Sessão inválida ou expirada. Entre novamente.');
    c.set('auth', auth);
    await next();
  };
  api.use('/auth/logout', requireAuth);
  api.use('/auth/me', requireAuth);
  api.use('/sync/*', requireAuth);
  api.use('/backup/*', requireAuth);

  api.get('/health', (c) => c.json({ ok: true, time: nowIso() }));

  api.post('/auth/login', async (c) => {
    const body = loginBodySchema.safeParse(await readJson(c));
    if (!body.success) return fail(c, 400, 'invalid_body', issueMessage(body.error));
    const { email, password, device_id: deviceId, device_name: deviceName } = body.data;
    const key = email.toLowerCase();
    const wait = limiter.check(key);
    if (wait > 0) {
      return fail(c, 429, 'too_many_attempts', `Muitas tentativas. Tente de novo em ${Math.ceil(wait / 60)} min.`, {
        retry_after: wait,
      });
    }
    const user = findUserByEmail(db, email);
    let ok = false;
    if (user) ok = await verifyPassword(user.password_hash, password);
    else await verifyPassword(await dummyHash(), password); // mesmo tempo de resposta, com ou sem e-mail
    if (!user || !ok) {
      limiter.fail(key);
      return fail(c, 401, 'invalid_credentials', 'E-mail ou senha incorretos.');
    }
    limiter.reset(key);
    const session = createSession(db, {
      userId: user.id, deviceId, deviceName, ttlDays: cfg.sessionDays, now: new Date(),
    });
    return c.json({
      token: session.token,
      expires_at: session.expiresAt,
      user: { id: user.id, email: user.email },
      server_time: nowIso(),
    });
  });

  api.get('/auth/me', (c) => {
    const auth = c.get('auth');
    const user = stmt(db, 'SELECT id, email FROM users WHERE id = ?').get(auth.userId);
    return c.json({ user, device_id: auth.deviceId, server_time: nowIso() });
  });

  api.post('/auth/logout', (c) => {
    revokeSession(db, c.get('auth').sessionId, new Date());
    return c.json({ ok: true });
  });

  api.post(
    '/sync/push',
    bodyLimit({ maxSize: 10 * MB, onError: (c) => fail(c, 413, 'payload_too_large', 'Lote grande demais.') }),
    async (c) => {
      const auth = c.get('auth');
      const body = pushBodySchema.safeParse(await readJson(c));
      if (!body.success) return fail(c, 400, 'invalid_body', issueMessage(body.error));
      const results = applyOps(db, registry, { userId: auth.userId, now: nowIso }, body.data.ops, { validate });
      return c.json({ results, last_seq: lastSeq(db, auth.userId), server_time: nowIso() });
    },
  );

  api.get('/sync/pull', (c) => {
    const auth = c.get('auth');
    const query = pullQuerySchema.safeParse(c.req.query());
    if (!query.success) return fail(c, 400, 'invalid_query', issueMessage(query.error));
    const result = pullChanges(db, registry, auth.userId, query.data.since, query.data.limit);
    return c.json({ ...result, server_time: nowIso() });
  });

  api.get('/backup/export', (c) => {
    const auth = c.get('auth');
    const file = exportAll(db, registry, auth.userId, nowIso());
    c.header('Content-Disposition', `attachment; filename="nexo-backup-${file.exported_at.slice(0, 10)}.json"`);
    return c.json(file);
  });

  api.post(
    '/backup/import',
    bodyLimit({ maxSize: 100 * MB, onError: (c) => fail(c, 413, 'payload_too_large', 'Arquivo grande demais.') }),
    async (c) => {
      const auth = c.get('auth');
      const body = importBodySchema.safeParse(await readJson(c));
      if (!body.success) return fail(c, 400, 'invalid_body', `Arquivo de backup inválido. ${issueMessage(body.error)}`);
      const summary = importData(db, registry, { userId: auth.userId, now: nowIso }, body.data.tables, validate);
      return c.json(summary);
    },
  );

  app.route('/api', api);
  app.all('/api/*', (c) => fail(c, 404, 'not_found', 'Rota não encontrada.'));

  // O mesmo servidor entrega o app (PWA): arquivos estáticos e, para qualquer outra rota, o index.html.
  if (existsSync(cfg.staticDir)) {
    app.use('*', async (c, next) => {
      await next();
      if (c.req.path.startsWith('/assets/')) c.header('Cache-Control', 'public, max-age=31536000, immutable');
      else c.header('Cache-Control', 'no-cache'); // index.html, sw.js e manifest sempre revalidam
    });
    app.use('*', serveStatic({ root: cfg.staticDir }));
    app.get('*', serveStatic({ path: `${cfg.staticDir}/index.html` }));
  } else {
    app.get('/', (c) => c.text('NEXO: API no ar. A pasta do app (dist) ainda não existe; ela passa a existir na Parte 3.'));
  }

  app.onError((err, c) => {
    console.error('Erro não tratado:', err);
    return c.json({ error: 'internal_error', message: 'Erro interno do servidor.' }, 500);
  });

  return app;
}
