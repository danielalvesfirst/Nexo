import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, EmptyState, inputClass } from '../../../components/ui.tsx';
import { formatShortDate } from '../../../lib/dates.ts';
import { errorMessage } from '../../../lib/errors.ts';
import { dateInZone } from '../../../lib/time.ts';
import { showToast } from '../../../lib/toast.ts';
import type { ProjectRecord } from '../../../types/records.ts';
import { tasks } from '../../tasks/service.ts';
import { useTasksData } from '../../tasks/ui/useTasksData.ts';
import { PROJECT_COLORS, PROJECT_ICONS, buildProjectTree, flattenTree, projectProgress, projectScope } from '../domain.ts';
import { COLOR_NAMES, PROJECT_ICON_COMPONENTS, iconFor } from './icons.ts';

export function ProjectsPage() {
  const data = useTasksData();
  const [editing, setEditing] = useState<ProjectRecord | 'new' | null>(null);
  const today = dateInZone();
  const rows = data ? flattenTree(buildProjectTree(data.projects)) : [];
  const allTasks = data ? data.items.map((i) => i.task) : [];

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-4xl">Projetos</h1>
        <Button onClick={() => setEditing('new')}>
          <Plus size={18} aria-hidden="true" />
          Novo projeto
        </Button>
      </div>
      <p className="mt-3 text-ink-2">Agrupe tarefas por assunto. O progresso conta as tarefas concluídas do projeto e dos subprojetos.</p>

      <div className="mt-8">
        {!data ? (
          <p className="py-10 text-center text-ink-3" role="status">
            Carregando…
          </p>
        ) : rows.length === 0 ? (
          <EmptyState title="Nenhum projeto ainda">Crie um para reunir as tarefas de um assunto, como uma disciplina ou uma reforma.</EmptyState>
        ) : (
          <ul className="border-t border-line">
            {rows.map(({ project, depth }) => {
              const Icon = iconFor(project.icon);
              const { done, total, ratio } = projectProgress(project.id, data.projects, allTasks);
              const span =
                project.start_date && project.end_date ? `${formatShortDate(project.start_date, today)} a ${formatShortDate(project.end_date, today)}`
                : project.end_date ? `até ${formatShortDate(project.end_date, today)}`
                : project.start_date ? `desde ${formatShortDate(project.start_date, today)}`
                : null;
              return (
                <li key={project.id} className="flex items-center gap-3 border-b border-line py-3.5" style={{ paddingLeft: depth * 22 }}>
                  <Icon size={22} style={{ color: project.color ?? undefined }} className="shrink-0 text-ink-3" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <Link to={`/tasks?projeto=${project.id}`} className="font-semibold hover:underline">
                      {project.name}
                    </Link>
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-ink-3">
                      <span>{total === 0 ? 'Sem tarefas' : `${done} de ${total} concluídas`}</span>
                      {span && <span>{span}</span>}
                    </p>
                    <div className="mt-2 h-1 rounded bg-line" role="progressbar" aria-label={`Progresso de ${project.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
                      <div className="h-1 rounded" style={{ width: `${ratio * 100}%`, background: project.color ?? 'var(--ink)' }} />
                    </div>
                  </div>
                  <button type="button" aria-label={`Editar ${project.name}`} onClick={() => setEditing(project)} className="grid size-11 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-sunk hover:text-ink">
                    <Pencil size={18} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {editing && data && <ProjectEditor key={editing === 'new' ? 'novo' : editing.id} project={editing === 'new' ? null : editing} all={data.projects} onClose={() => setEditing(null)} />}
    </>
  );
}

export function ProjectEditor({ project, all, onClose }: { project: ProjectRecord | null; all: ProjectRecord[]; onClose: () => void }) {
  const [name, setName] = useState(project?.name ?? '');
  const [color, setColor] = useState<string | null>(project?.color ?? PROJECT_COLORS[0]);
  const [icon, setIcon] = useState<string | null>(project?.icon ?? 'Folder');
  const [start, setStart] = useState(project?.start_date ?? '');
  const [end, setEnd] = useState(project?.end_date ?? '');
  const [parent, setParent] = useState(project?.parent_id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const blocked = project ? projectScope(project.id, all) : new Set<string>(); // não pode ficar dentro de si nem de um subprojeto
  const parents = flattenTree(buildProjectTree(all)).filter((n) => !blocked.has(n.project.id));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const fields = { name, color, icon, start_date: start || null, end_date: end || null, parent_id: parent || null };
    try {
      if (project) await tasks.updateProject(project.id, fields);
      else await tasks.createProject(fields);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  async function remove() {
    if (!project) return;
    if (!window.confirm(`Remover o projeto "${project.name}"? As tarefas dele continuam existindo, sem projeto.`)) return;
    await tasks.removeProject(project.id);
    showToast('Projeto removido.');
    onClose();
  }

  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onClose={onClose}
      aria-label={project ? 'Editar projeto' : 'Novo projeto'}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100vw-2rem))] overflow-y-auto rounded-xl bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/45 max-md:mx-0 max-md:mb-0 max-md:mt-auto max-md:w-full max-md:max-w-none max-md:rounded-b-none"
    >
      <form onSubmit={submit} className="nexo-rise flex flex-col gap-5 p-5 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <h2 className="text-2xl">{project ? 'Editar projeto' : 'Novo projeto'}</h2>
        <div>
          <label htmlFor="project-name" className="mb-1.5 block text-sm font-semibold">
            Nome
          </label>
          <input id="project-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
        </div>
        <div role="radiogroup" aria-label="Cor" className="flex flex-wrap gap-2">
          {PROJECT_COLORS.map((c, i) => (
            <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={COLOR_NAMES[i]} onClick={() => setColor(c)} className={`size-9 rounded-full border-2 ${color === c ? 'border-ink' : 'border-transparent'}`} style={{ background: c }} />
          ))}
        </div>
        <div role="radiogroup" aria-label="Ícone" className="flex flex-wrap gap-1">
          {PROJECT_ICONS.map((key) => {
            const { icon: Icon, label } = PROJECT_ICON_COMPONENTS[key];
            return (
              <button key={key} type="button" role="radio" aria-checked={icon === key} aria-label={label} title={label} onClick={() => setIcon(key)} className={`grid size-11 place-items-center rounded-md ${icon === key ? 'bg-mark text-mark-ink' : 'text-ink-2 hover:bg-sunk'}`}>
                <Icon size={20} aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="project-start" className="mb-1.5 block text-sm font-semibold">
              Início
            </label>
            <input id="project-start" type="date" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div>
            <label htmlFor="project-end" className="mb-1.5 block text-sm font-semibold">
              Fim
            </label>
            <input id="project-end" type="date" className={inputClass} value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        <div>
          <label htmlFor="project-parent" className="mb-1.5 block text-sm font-semibold">
            Dentro de
          </label>
          <select id="project-parent" className={`${inputClass} min-h-11`} value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">Nenhum (projeto principal)</option>
            {parents.map(({ project: p, depth }) => (
              <option key={p.id} value={p.id}>
                {'\u00A0\u00A0'.repeat(depth)}
                {p.name}
              </option>
            ))}
          </select>
        </div>
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          {project ? (
            <Button variant="danger" onClick={() => void remove()}>
              Remover
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-3">
            <Button variant="quiet" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>
              Salvar
            </Button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
