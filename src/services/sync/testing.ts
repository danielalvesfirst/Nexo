// Apoio aos testes (não entra no app): campos padrão e relógio de teste.
export const T0 = Date.parse('2026-11-28T09:00:00.000Z');
export const at = (min: number): string => new Date(T0 + min * 60_000).toISOString();

export const taskFields = (title: string, over: Record<string, unknown> = {}) => ({
  title, description: null, status: 'inbox', priority: 0, due_date: null, planned_start: null,
  estimated_minutes: null, project_id: null, position: 0, recurrence_rule: null, completed_at: null, ...over,
});

export const noteFields = (title: string, body: string, over: Record<string, unknown> = {}) => ({
  title, body, conflict_of: null, ...over,
});
