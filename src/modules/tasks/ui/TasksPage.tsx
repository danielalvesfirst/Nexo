import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, EmptyState, inputClass } from '../../../components/ui.tsx';
import { errorMessage } from '../../../lib/errors.ts';
import { dateInZone } from '../../../lib/time.ts';
import { showToast } from '../../../lib/toast.ts';
import { EMPTY_FILTER, KANBAN_STATUSES, filterItems, groupByDue, groupByPriority, groupByStatus, isFilterEmpty, sortItems } from '../domain.ts';
import type { Group, SavedFilter, SortKey, TaskFilter, TaskItem, ViewKey } from '../domain.ts';
import { tasks } from '../service.ts';
import { FilterBar } from './FilterBar.tsx';
import { KanbanBoard } from './KanbanBoard.tsx';
import { TaskRow } from './TaskRow.tsx';
import { useTasksData } from './useTasksData.ts';

const VIEWS: [ViewKey, string][] = [['list', 'Lista'], ['due', 'Prazo'], ['priority', 'Prioridade'], ['kanban', 'Kanban']];
const SORTS: [SortKey, string][] = [['manual', 'Ordem manual'], ['due', 'Prazo'], ['priority', 'Prioridade'], ['created', 'Mais recentes']];
const VIEW_KEY = 'nexo.tasks.view';

function readView(): ViewKey {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return VIEWS.some(([k]) => k === v) ? (v as ViewKey) : 'list';
  } catch {
    return 'list';
  }
}

export function TasksPage() {
  const data = useTasksData();
  const [params] = useSearchParams();
  const projectParam = params.get('projeto');
  const today = dateInZone();
  const [view, setViewState] = useState<ViewKey>(readView);
  const [sort, setSort] = useState<SortKey>('manual');
  const [filter, setFilter] = useState<TaskFilter>(() => ({ ...EMPTY_FILTER, projectId: projectParam ?? 'any' }));
  const [title, setTitle] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filterName, setFilterName] = useState('');

  useEffect(() => {
    if (projectParam) setFilter((f) => ({ ...f, projectId: projectParam })); // veio da tela de projetos
  }, [projectParam]);

  const setView = (v: ViewKey) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* sem armazenamento: vale só agora */
    }
  };

  async function add(event: FormEvent) {
    event.preventDefault();
    if (title.trim() === '') return;
    try {
      await tasks.createTask({ title, project_id: typeof filter.projectId === 'string' && filter.projectId !== 'any' ? filter.projectId : null });
      setTitle('');
    } catch (error) {
      showToast(errorMessage(error));
    }
  }

  async function toggle(item: TaskItem) {
    const previous = item.task.status;
    try {
      await tasks.updateTask(item.task.id, { status: previous === 'done' ? 'todo' : 'done' });
      if (previous !== 'done') {
        showToast('Tarefa concluída.', { actionLabel: 'Desfazer', onAction: () => void tasks.updateTask(item.task.id, { status: previous }) });
      }
    } catch (error) {
      showToast(errorMessage(error));
    }
  }

  async function saveCurrent(event: FormEvent) {
    event.preventDefault();
    try {
      await tasks.saveFilter(filterName, { filter, view, sort });
      setSaving(false);
      setFilterName('');
      showToast('Filtro salvo.');
    } catch (error) {
      showToast(errorMessage(error));
    }
  }
  const applySaved = (saved: SavedFilter) => {
    setFilter(saved.definition.filter);
    setView(saved.definition.view);
    setSort(saved.definition.sort);
  };

  let body: ReactNode;
  if (!data) {
    body = (
      <p className="py-10 text-center text-ink-3" role="status">
        Carregando…
      </p>
    );
  } else {
    const effective: TaskFilter = view === 'kanban' ? { ...filter, statuses: KANBAN_STATUSES } : filter;
    const filtered = filterItems(data.items, effective, today, data.projects);
    const groups: Group[] =
      view === 'due' ? groupByDue(filtered, today)
      : view === 'priority' ? groupByPriority(filtered)
      : view === 'kanban' ? groupByStatus(filtered, KANBAN_STATUSES)
      : [{ key: 'all', label: '', items: sortItems(filtered, sort) }];
    if (data.items.length === 0) {
      body = <EmptyState title="Nenhuma tarefa ainda">Escreva a primeira acima, ou organize o que já está na caixa de entrada.</EmptyState>;
    } else if (view === 'kanban') {
      body = <KanbanBoard groups={groups} today={today} />;
    } else if (filtered.length === 0) {
      body = (
        <EmptyState title="Nenhuma tarefa com esses filtros">
          {isFilterEmpty(filter) ? 'Tudo em dia por aqui.' : 'Tente tirar algum filtro.'}
        </EmptyState>
      );
    } else {
      body = (
        <div className="flex flex-col gap-8">
          {groups.map((g) => (
            <section key={g.key} aria-label={g.label || 'Tarefas'}>
              {g.label && (
                <h2 className="mb-1 flex items-baseline gap-2 text-xl">
                  {g.label}
                  <span className="font-sans text-sm font-normal text-ink-3">{g.items.length}</span>
                </h2>
              )}
              <ul className="border-t border-line">
                {g.items.map((item) => (
                  <TaskRow key={item.task.id} item={item} today={today} onToggle={toggle} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      );
    }
  }

  return (
    <>
      <h1 className="text-4xl">Tarefas</h1>

      <form onSubmit={add} className="mt-8 flex gap-2">
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nova tarefa" aria-label="Nova tarefa" maxLength={500} enterKeyHint="send" />
        <Button type="submit" disabled={title.trim() === ''}>
          Adicionar
        </Button>
      </form>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div role="radiogroup" aria-label="Visão" className="inline-flex rounded-md border border-line-strong p-0.5">
          {VIEWS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={view === key}
              onClick={() => setView(key)}
              className={`min-h-10 rounded px-3 text-sm font-semibold ${view === key ? 'bg-mark text-mark-ink' : 'text-ink-2 hover:bg-sunk'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {view === 'list' && (
            <select aria-label="Ordenar por" className="min-h-10 rounded-md border border-line-strong bg-surface px-3 text-sm text-ink" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {SORTS.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          )}
          <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)} className="min-h-10 text-sm font-semibold underline underline-offset-4 md:hidden">
            {filtersOpen ? 'Ocultar filtros' : isFilterEmpty(filter) ? 'Filtros' : 'Filtros (ativos)'}
          </button>
        </div>
      </div>

      <div className={`mt-4 ${filtersOpen ? '' : 'hidden md:block'}`}>
        {data && <FilterBar filter={filter} onChange={setFilter} projects={data.projects} tags={data.tags} showStatus={view !== 'kanban'} />}
        {data && (data.savedFilters.length > 0 || !isFilterEmpty(filter)) && (
          <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Filtros salvos">
            {data.savedFilters.map((saved) => (
              <span key={saved.id} className="inline-flex items-center rounded-full border border-line-strong">
                <button type="button" onClick={() => applySaved(saved)} className="min-h-9 pl-3 pr-1.5 text-sm font-semibold hover:text-ink-2">
                  {saved.name}
                </button>
                <button type="button" aria-label={`Apagar o filtro ${saved.name}`} onClick={() => void tasks.removeSavedFilter(saved.id)} className="grid size-9 place-items-center text-ink-3 hover:text-bad">
                  <X size={14} aria-hidden="true" />
                </button>
              </span>
            ))}
            {!isFilterEmpty(filter) &&
              (saving ? (
                <form onSubmit={saveCurrent} className="flex gap-2">
                  <input className="min-h-9 rounded-md border border-line-strong bg-surface px-3 text-sm" value={filterName} onChange={(e) => setFilterName(e.target.value)} placeholder="Nome do filtro" aria-label="Nome do filtro" autoFocus maxLength={60} />
                  <Button type="submit" className="min-h-9 px-3 text-sm" disabled={filterName.trim() === ''}>
                    Salvar
                  </Button>
                </form>
              ) : (
                <button type="button" onClick={() => setSaving(true)} className="min-h-9 text-sm font-semibold text-ink-2 underline underline-offset-4 hover:text-ink">
                  Salvar este filtro
                </button>
              ))}
          </div>
        )}
      </div>

      <div className="mt-8">{body}</div>
    </>
  );
}
