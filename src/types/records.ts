import type { SyncRecord } from '../services/sync/types.ts';

export type TaskStatus = 'inbox' | 'todo' | 'in_progress' | 'done' | 'archived';

export interface TaskRecord extends SyncRecord {
  title: string;
  description: string | null;
  status: TaskStatus;
  /** 0 nenhuma · 1 baixa · 2 média · 3 alta · 4 urgente */
  priority: 0 | 1 | 2 | 3 | 4;
  due_date: string | null;
  planned_start: string | null;
  estimated_minutes: number | null;
  project_id: string | null;
  position: number;
  recurrence_rule: string | null;
  completed_at: string | null;
}

export interface ProjectRecord extends SyncRecord {
  name: string;
  color: string | null;
  icon: string | null;
  parent_id: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface TagRecord extends SyncRecord {
  name: string;
  color: string | null;
}

export interface TaskTagRecord extends SyncRecord {
  task_id: string;
  tag_id: string;
}

export interface SubtaskRecord extends SyncRecord {
  task_id: string;
  title: string;
  done: 0 | 1;
  position: number;
}

export interface SavedFilterRecord extends SyncRecord {
  name: string;
  entity: string;
  /** JSON: { filter, view, sort } */
  definition: string;
  position: number;
}

export interface CategoryRecord extends SyncRecord {
  name: string;
  color: string | null;
}

/** Evento com hora usa starts_at/ends_at (UTC); de dia inteiro usa start_date/end_date (end_date inclusive). */
export interface EventRecord extends SyncRecord {
  title: string;
  description: string | null;
  location: string | null;
  url: string | null;
  category_id: string | null;
  all_day: 0 | 1;
  starts_at: string | null;
  ends_at: string | null;
  start_date: string | null;
  end_date: string | null;
  recurrence_rule: string | null;
}

/** Mudança de UMA ocorrência de evento recorrente. Campos nulos herdam do evento. */
export interface EventExceptionRecord extends SyncRecord {
  event_id: string;
  /** Início original da ocorrência: UTC (com hora) ou data (dia inteiro). */
  original_start: string;
  cancelled: 0 | 1;
  title: string | null;
  description: string | null;
  location: string | null;
  starts_at: string | null;
  ends_at: string | null;
  start_date: string | null;
  end_date: string | null;
}

export type ReminderTarget = 'task' | 'event';

/** Aviso de uma tarefa ou de um evento. `remind_at` é o próximo disparo (UTC); `notified_at` marca que ele já foi avisado. */
export interface ReminderRecord extends SyncRecord {
  target_type: ReminderTarget;
  target_id: string;
  /** Antecedência em minutos (0 = na hora). */
  offset_minutes: number;
  remind_at: string;
  notified_at: string | null;
}
