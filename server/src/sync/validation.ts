import { z } from 'zod';
import { isIsoDate, isIsoDatetime, isUuid } from '../lib/formats.ts';
import type { PushOp } from './apply.ts';
import type { Column, Registry, TableMeta } from './registry.ts';

const uuid = z.string().refine(isUuid, 'esperado um UUID');
const datetime = z
  .string()
  .refine(isIsoDatetime, 'esperado data/hora ISO 8601 UTC com milissegundos, ex.: 2026-11-28T12:00:00.000Z');
const date = z.string().refine(isIsoDate, 'esperado uma data AAAA-MM-DD');
const dateOrDatetime = z.string().refine((s) => isIsoDatetime(s) || isIsoDate(s), 'esperado data ou data/hora ISO 8601');

/** O formato de cada coluna de texto sai do nome dela (as convenções estão no cabeçalho da migration). */
function textSchema(name: string): z.ZodType {
  if (name === 'id' || name.endsWith('_id') || name === 'conflict_of') return uuid;
  if (name.endsWith('_at') || name === 'planned_start') return datetime;
  if (name.endsWith('_date')) return date;
  if (name === 'original_start') return dateOrDatetime;
  return z.string().max(1_000_000);
}

function columnSchema(col: Column): z.ZodType {
  const base: z.ZodType =
    col.type === 'INTEGER' ? z.number().int() : col.type === 'REAL' ? z.number() : textSchema(col.name);
  return col.notNull ? base : base.nullable();
}

/** Schema Zod de um registro, gerado das colunas reais da tabela: não há segunda lista para manter. */
export function buildRecordSchema(meta: TableMeta): z.ZodType {
  const shape: Record<string, z.ZodType> = {};
  for (const col of meta.columns) {
    if (col.name === 'server_seq') continue; // é do servidor
    const schema = columnSchema(col);
    shape[col.name] = col.name === 'user_id' ? schema.optional() : schema; // user_id é sobrescrito
  }
  return z.object(shape).strict(); // campo desconhecido = erro, para bug do cliente aparecer cedo
}

function firstIssue(err: { issues: { path: PropertyKey[]; message: string }[] }): string {
  const issue = err.issues[0];
  return issue ? `${issue.path.map(String).join('.') || 'registro'}: ${issue.message}` : 'Registro inválido.';
}

/** Devolve o validador usado pelo applyOps: mensagem de erro, ou null se o registro está certo. */
export function makeValidator(registry: Registry): (op: PushOp) => string | null {
  const schemas = new Map<string, z.ZodType>();
  return (op) => {
    const meta = registry.get(op.table);
    if (!meta) return `Tabela desconhecida: ${op.table}`;
    let schema = schemas.get(op.table);
    if (!schema) {
      schema = buildRecordSchema(meta);
      schemas.set(op.table, schema);
    }
    const result = schema.safeParse(op.record);
    return result.success ? null : firstIssue(result.error);
  };
}

export const issueMessage = firstIssue;

export const loginBodySchema = z.object({
  email: z
    .string()
    .trim()
    .max(254)
    .refine((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), 'e-mail inválido'),
  password: z.string().min(1).max(1024),
  device_id: uuid,
  device_name: z.string().trim().min(1).max(80),
});

export const pushBodySchema = z.object({
  ops: z
    .array(
      z.object({
        op_id: uuid,
        table: z.string().min(1).max(64),
        base_updated_at: datetime.nullable(),
        record: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(500),
});

export const pullQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});

export const importBodySchema = z.object({
  app: z.literal('nexo'),
  format_version: z.literal(1),
  tables: z.record(z.string(), z.array(z.unknown())),
});
