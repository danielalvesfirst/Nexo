/** As 20 tabelas de dados sincronizadas (as mesmas do servidor e da especificação). */
export const SYNC_TABLES = [
  'projects', 'tasks', 'subtasks', 'tags', 'task_tags', 'categories', 'events', 'event_exceptions',
  'reminders', 'habits', 'habit_entries', 'subjects', 'assessments', 'goals', 'goal_links',
  'notes', 'note_links', 'saved_filters', 'focus_sessions', 'activity_log',
] as const;

export type TableName = (typeof SYNC_TABLES)[number];

export const isTableName = (s: string): s is TableName => (SYNC_TABLES as readonly string[]).includes(s);
