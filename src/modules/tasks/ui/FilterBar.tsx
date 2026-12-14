import { inputClass } from '../../../components/ui.tsx';
import type { ProjectRecord, TagRecord, TaskStatus } from '../../../types/records.ts';
import { buildProjectTree, flattenTree } from '../../projects/domain.ts';
import { PRIORITY_LABEL, STATUS_LABEL, isFilterEmpty, EMPTY_FILTER } from '../domain.ts';
import type { DueFilter, TaskFilter } from '../domain.ts';

const DUE_OPTIONS: [DueFilter, string][] = [
  ['any', 'Qualquer prazo'], ['overdue', 'Atrasadas'], ['today', 'Hoje'], ['next7', 'Próximos 7 dias'], ['none', 'Sem prazo'],
];
const STATUS_OPTIONS: TaskStatus[] = ['todo', 'in_progress', 'done', 'archived'];
const selectClass = 'min-h-11 rounded-md border border-line-strong bg-surface px-3 text-[15px] text-ink';

export function FilterBar({
  filter, onChange, projects, tags, showStatus,
}: { filter: TaskFilter; onChange: (f: TaskFilter) => void; projects: ProjectRecord[]; tags: TagRecord[]; showStatus: boolean }) {
  const set = (patch: Partial<TaskFilter>) => onChange({ ...filter, ...patch });
  const flat = flattenTree(buildProjectTree(projects));
  const projectValue = filter.projectId === 'any' ? 'any' : filter.projectId === null ? 'none' : filter.projectId;
  return (
    <div className="flex flex-col gap-3">
      <input
        type="search"
        className={inputClass}
        placeholder="Buscar por título, descrição, etiqueta ou projeto"
        aria-label="Buscar tarefas"
        value={filter.text}
        onChange={(e) => set({ text: e.target.value })}
      />
      <div className="flex flex-wrap gap-2">
        {showStatus && (
          <select aria-label="Status" className={selectClass} value={filter.statuses[0] ?? ''} onChange={(e) => set({ statuses: e.target.value ? [e.target.value as TaskStatus] : [] })}>
            <option value="">Abertas</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        )}
        <select aria-label="Prazo" className={selectClass} value={filter.due} onChange={(e) => set({ due: e.target.value as DueFilter })}>
          {DUE_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Prioridade"
          className={selectClass}
          value={filter.priorities.length === 1 ? String(filter.priorities[0]) : ''}
          onChange={(e) => set({ priorities: e.target.value === '' ? [] : [Number(e.target.value)] })}
        >
          <option value="">Qualquer prioridade</option>
          {[4, 3, 2, 1, 0].map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
        <select
          aria-label="Projeto"
          className={selectClass}
          value={projectValue}
          onChange={(e) => set({ projectId: e.target.value === 'any' ? 'any' : e.target.value === 'none' ? null : e.target.value })}
        >
          <option value="any">Todos os projetos</option>
          <option value="none">Sem projeto</option>
          {flat.map(({ project, depth }) => (
            <option key={project.id} value={project.id}>
              {'\u00A0\u00A0'.repeat(depth)}
              {project.name}
            </option>
          ))}
        </select>
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Etiquetas">
          {tags.map((tag) => {
            const on = filter.tagIds.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                aria-pressed={on}
                onClick={() => set({ tagIds: on ? filter.tagIds.filter((id) => id !== tag.id) : [...filter.tagIds, tag.id] })}
                className={`min-h-9 rounded-full border px-3 text-sm font-semibold ${on ? 'border-transparent bg-mark text-mark-ink' : 'border-line-strong text-ink-2 hover:bg-sunk'}`}
              >
                #{tag.name}
              </button>
            );
          })}
        </div>
      )}
      {!isFilterEmpty(filter) && (
        <div>
          <button type="button" onClick={() => onChange(EMPTY_FILTER)} className="min-h-9 text-sm font-semibold text-ink-2 underline underline-offset-4 hover:text-ink">
            Limpar filtros
          </button>
        </div>
      )}
    </div>
  );
}
