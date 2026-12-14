import { savepoint, stmt, transaction } from '../db.ts';
import type { SqlDb } from '../db.ts';
import { isIsoDatetime } from '../lib/formats.ts';
import { NEXO_NAMESPACE, uuidV5 } from '../lib/uuid.ts';
import { CONFLICT_TEXT_FIELDS } from './registry.ts';
import type { Registry, TableMeta } from './registry.ts';

export type Row = Record<string, unknown>;

export interface PushOp {
  op_id: string;
  table: string;
  /** updated_at da versão do servidor sobre a qual esta edição foi feita (null = registro novo). */
  base_updated_at: string | null;
  /** O registro INTEIRO: todas as colunas, menos server_seq (user_id é opcional e sempre sobrescrito). */
  record: Row;
}

/**
 * applied   = gravado.
 * stale     = já existe uma versão mais nova; esta foi descartada (o pull traz a vencedora).
 * duplicate = esta operação já tinha sido aplicada antes (reenvio).
 * rejected  = inválida; NÃO foi gravada e deve continuar visível no app como erro.
 * Os três primeiros significam "confirmado": o cliente pode tirar a operação da fila.
 */
export type OpStatus = 'applied' | 'stale' | 'duplicate' | 'rejected';

export interface OpResult {
  op_id: string;
  status: OpStatus;
  error?: string;
  /** Notas: id da cópia criada para não perder a versão que perdeu o conflito. */
  conflict_copy_id?: string;
}

export interface ApplyContext {
  userId: string;
  now: () => string;
}

export interface ApplyOptions {
  /** Cria cópia de conflito em notas editadas ao mesmo tempo (padrão: true). */
  detectConflicts?: boolean;
  /** Guarda o op_id para reenvios não serem reaplicados (padrão: true). */
  recordOps?: boolean;
  /** Validação extra (Zod) antes de gravar: devolve a mensagem de erro ou null. */
  validate?: (op: PushOp) => string | null;
}

interface Resolved {
  detectConflicts: boolean;
  recordOps: boolean;
  validate?: (op: PushOp) => string | null;
  maxUpdatedAt: string;
}

/** Relógio de aparelho adiantado além disto vence todo conflito para sempre: recusamos. */
const MAX_CLOCK_AHEAD_MS = 10 * 60_000;

/** Versão mais recente vence; no empate de updated_at, o maior device_id (determinístico). */
export function compareVersions(a: Row, b: Row): number {
  const ua = String(a.updated_at);
  const ub = String(b.updated_at);
  if (ua !== ub) return ua < ub ? -1 : 1;
  const da = String(a.device_id);
  const dbb = String(b.device_id);
  if (da !== dbb) return da < dbb ? -1 : 1;
  return 0;
}

const bindable = (v: unknown) => (v === undefined ? null : v);
const reject = (op: PushOp, error: string): OpResult => ({ op_id: op.op_id, status: 'rejected', error });
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Aplica um lote de operações numa única transação; cada operação tem seu savepoint, então uma
 * inválida é rejeitada sozinha e as outras seguem. Devolve um resultado por operação, na ordem.
 */
export function applyOps(
  db: SqlDb,
  registry: Registry,
  ctx: ApplyContext,
  ops: PushOp[],
  options: ApplyOptions = {},
): OpResult[] {
  const opts: Resolved = {
    detectConflicts: options.detectConflicts ?? true,
    recordOps: options.recordOps ?? true,
    validate: options.validate,
    maxUpdatedAt: new Date(Date.parse(ctx.now()) + MAX_CLOCK_AHEAD_MS).toISOString(),
  };
  return transaction(db, () => {
    stmt(db, 'INSERT OR IGNORE INTO sync_state (user_id, last_seq) VALUES (?, 0)').run(ctx.userId);
    return ops.map((op): OpResult => {
      try {
        return savepoint(db, () => applyOne(db, registry, ctx, op, opts));
      } catch (err) {
        return reject(op, messageOf(err));
      }
    });
  });
}

function applyOne(db: SqlDb, registry: Registry, ctx: ApplyContext, op: PushOp, opts: Resolved): OpResult {
  const meta = registry.get(op.table);
  if (!meta) return reject(op, `Tabela desconhecida: ${op.table}`);
  const invalid = checkShape(meta, op.record, opts.maxUpdatedAt) ?? opts.validate?.(op) ?? null;
  if (invalid) return reject(op, invalid);

  if (opts.recordOps && stmt(db, 'SELECT 1 AS found FROM applied_ops WHERE op_id = ?').get(op.op_id)) {
    return { op_id: op.op_id, status: 'duplicate' };
  }

  const incoming: Row = { ...op.record, user_id: ctx.userId }; // nunca confiar no user_id do cliente
  const existing = stmt(db, `SELECT * FROM "${meta.name}" WHERE id = ?`).get(incoming.id) as Row | undefined;
  if (existing && existing.user_id !== ctx.userId) return reject(op, 'Este id pertence a outro usuário.');

  let status: OpStatus = 'applied';
  let copyId: string | undefined;
  if (!existing) {
    insertRow(db, meta, incoming, nextSeq(db, ctx.userId));
  } else {
    const incomingWins = compareVersions(incoming, existing) > 0;
    if (opts.detectConflicts) copyId = saveConflictCopy(db, meta, ctx, op, incoming, existing, incomingWins);
    if (incomingWins) updateRow(db, meta, incoming, nextSeq(db, ctx.userId));
    else status = 'stale';
  }

  if (opts.recordOps) {
    stmt(db, 'INSERT INTO applied_ops (op_id, user_id, device_id, applied_at) VALUES (?, ?, ?, ?)').run(
      op.op_id,
      ctx.userId,
      String(incoming.device_id),
      ctx.now(),
    );
  }
  return copyId ? { op_id: op.op_id, status, conflict_copy_id: copyId } : { op_id: op.op_id, status };
}

/** Defesa do próprio núcleo (o Zod faz a validação detalhada antes, na borda HTTP). */
function checkShape(meta: TableMeta, rec: Row, maxUpdatedAt: string): string | null {
  if (typeof rec !== 'object' || rec === null || Array.isArray(rec)) return 'Registro inválido.';
  const known = new Set(meta.recordColumns);
  for (const key of Object.keys(rec)) {
    if (!known.has(key)) return `Campo desconhecido em ${meta.name}: ${key}`;
  }
  for (const col of meta.recordColumns) {
    if (col !== 'user_id' && !(col in rec)) return `Campo ausente em ${meta.name}: ${col}`;
  }
  const { id, device_id: deviceId, created_at: createdAt, updated_at: updatedAt, deleted_at: deletedAt } = rec;
  if (typeof id !== 'string' || id === '') return 'id inválido.';
  if (typeof deviceId !== 'string' || deviceId === '') return 'device_id inválido.';
  if (!isIsoDatetime(createdAt)) return 'created_at deve ser ISO 8601 UTC com milissegundos.';
  if (!isIsoDatetime(updatedAt)) return 'updated_at deve ser ISO 8601 UTC com milissegundos.';
  if (deletedAt !== null && !isIsoDatetime(deletedAt)) return 'deleted_at inválido.';
  if (updatedAt > maxUpdatedAt) return 'updated_at está no futuro: confira o relógio do aparelho.';
  return null;
}

function insertRow(db: SqlDb, meta: TableMeta, row: Row, seq: number): void {
  const cols = meta.columns.map((c) => c.name);
  const sql = `INSERT INTO "${meta.name}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  stmt(db, sql).run(...cols.map((c) => (c === 'server_seq' ? seq : bindable(row[c]))));
}

function updateRow(db: SqlDb, meta: TableMeta, row: Row, seq: number): void {
  const cols = meta.columns.map((c) => c.name).filter((c) => c !== 'id' && c !== 'user_id' && c !== 'created_at');
  const sql = `UPDATE "${meta.name}" SET ${cols.map((c) => `"${c}" = ?`).join(', ')} WHERE id = ? AND user_id = ?`;
  stmt(db, sql).run(...cols.map((c) => (c === 'server_seq' ? seq : bindable(row[c]))), row.id, row.user_id);
}

function nextSeq(db: SqlDb, userId: string): number {
  const row = stmt(db, 'UPDATE sync_state SET last_seq = last_seq + 1 WHERE user_id = ? RETURNING last_seq').get(userId) as
    | { last_seq: number }
    | undefined;
  if (!row) throw new Error('sync_state ausente para o usuário.');
  return Number(row.last_seq);
}

/**
 * Edição simultânea de texto: a vencedora (updated_at mais recente) fica no registro e a perdedora
 * vira uma cópia. Só conta como simultânea se vier de OUTRO aparelho e NÃO tiver partido da versão
 * que o servidor tem agora. Devolve o id da cópia, se criou.
 */
function saveConflictCopy(
  db: SqlDb,
  meta: TableMeta,
  ctx: ApplyContext,
  op: PushOp,
  incoming: Row,
  existing: Row,
  incomingWins: boolean,
): string | undefined {
  const fields = CONFLICT_TEXT_FIELDS[meta.name];
  if (!fields) return undefined;
  const concurrent = op.base_updated_at !== existing.updated_at && existing.device_id !== incoming.device_id;
  if (!concurrent || !fields.some((f) => incoming[f] !== existing[f])) return undefined;

  const loser = incomingWins ? existing : incoming;
  const copyId = uuidV5(`conflito:${op.op_id}`, NEXO_NAMESPACE); // determinístico: reenvio não duplica
  if (!stmt(db, `SELECT 1 AS found FROM "${meta.name}" WHERE id = ?`).get(copyId)) {
    const now = ctx.now();
    insertRow(
      db,
      meta,
      {
        ...loser,
        id: copyId,
        user_id: ctx.userId,
        title: `${String(loser.title ?? '')} (cópia de conflito)`.trim(),
        conflict_of: existing.id,
        created_at: now,
        updated_at: now,
        deleted_at: null,
      },
      nextSeq(db, ctx.userId),
    );
  }
  return copyId;
}
