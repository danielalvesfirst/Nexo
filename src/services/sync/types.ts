import type { TableName } from '../../types/tables.ts';

/** Um registro de qualquer tabela sincronizada: as colunas de sincronização + as do módulo. */
export interface SyncRecord {
  id: string;
  user_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  /** Aparelho da última edição. */
  device_id: string;
  [column: string]: unknown;
}

/** Operação pendente de envio. No máximo uma "aberta" por registro: edições seguidas se fundem nela. */
export interface OutboxEntry {
  seq: number;
  op_id: string;
  table: TableName;
  record_id: string;
  /** updated_at da versão do servidor sobre a qual a edição foi feita (null = registro novo). */
  base_updated_at: string | null;
  record: SyncRecord;
  /** pending = a enviar · failed = o servidor recusou (fica visível até ser tentada de novo). */
  status: 'pending' | 'failed';
  error: string | null;
  attempts: number;
  created_at: string;
}

/** Versão do servidor que chegou num pull enquanto o registro local tinha edição pendente. */
export interface HeldRecord {
  key: string;
  table: TableName;
  record: SyncRecord;
  seq: number;
}

export type Settle =
  | { seq: number; outcome: 'applied' | 'stale' | 'duplicate' }
  | { seq: number; outcome: 'failed'; error: string };
