import type { SyncRecord } from './types.ts';

// Formatos trocados com o servidor (veja server/README.md).
export interface PushOpWire {
  op_id: string;
  table: string;
  base_updated_at: string | null;
  record: SyncRecord;
}
export interface OpResultWire {
  op_id: string;
  status: 'applied' | 'stale' | 'duplicate' | 'rejected';
  error?: string;
  conflict_copy_id?: string;
}
export interface PushResponse {
  results: OpResultWire[];
  last_seq: number;
  server_time: string;
}
export interface ChangeWire {
  table: string;
  seq: number;
  record: SyncRecord;
}
export interface PullResponse {
  changes: ChangeWire[];
  next_cursor: number;
  has_more: boolean;
  last_seq: number;
  server_time: string;
}

export type TransportErrorKind = 'network' | 'auth' | 'server' | 'client';

export class TransportError extends Error {
  kind: TransportErrorKind;
  status: number | null;
  constructor(kind: TransportErrorKind, message: string, status: number | null = null) {
    super(message);
    this.name = 'TransportError';
    this.kind = kind;
    this.status = status;
  }
}

export interface Transport {
  push(token: string, ops: PushOpWire[]): Promise<PushResponse>;
  pull(token: string, since: number, limit: number): Promise<PullResponse>;
}
