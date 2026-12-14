import type { ProjectRecord, TaskRecord } from '../../types/records.ts';

export interface ProjectNode {
  project: ProjectRecord;
  depth: number;
  children: ProjectNode[];
}

/** Árvore de projetos e subprojetos. Órfão (pai removido) vira raiz; ciclo (edição simultânea) é quebrado. */
export function buildProjectTree(projects: ProjectRecord[]): ProjectNode[] {
  const byId = new Map(projects.map((p) => [p.id, p] as const));
  const parentOf = (p: ProjectRecord): ProjectRecord | null => {
    if (!p.parent_id) return null;
    const parent = byId.get(p.parent_id);
    if (!parent) return null;
    const seen = new Set([p.id]);
    for (let cur: ProjectRecord | undefined = parent; cur; cur = cur.parent_id ? byId.get(cur.parent_id) : undefined) {
      if (seen.has(cur.id)) return null; // dá a volta: este vira raiz
      seen.add(cur.id);
    }
    return parent;
  };
  const nodes = new Map(projects.map((p) => [p.id, { project: p, depth: 0, children: [] as ProjectNode[] }] as const));
  const roots: ProjectNode[] = [];
  for (const p of projects) {
    const parent = parentOf(p);
    (parent ? nodes.get(parent.id)!.children : roots).push(nodes.get(p.id)!);
  }
  const byName = (a: ProjectNode, b: ProjectNode) => a.project.name.localeCompare(b.project.name, 'pt-BR');
  const finish = (list: ProjectNode[], depth: number): void => {
    list.sort(byName);
    for (const n of list) {
      n.depth = depth;
      finish(n.children, depth + 1);
    }
  };
  finish(roots, 0);
  return roots;
}

/** A árvore em ordem de leitura (pai antes dos filhos), para listas e seletores. */
export function flattenTree(nodes: ProjectNode[]): ProjectNode[] {
  return nodes.flatMap((n) => [n, ...flattenTree(n.children)]);
}

/** O projeto e todos os seus subprojetos. */
export function projectScope(id: string, projects: ProjectRecord[]): Set<string> {
  const scope = new Set<string>([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of projects) {
      if (p.parent_id && scope.has(p.parent_id) && !scope.has(p.id)) {
        scope.add(p.id);
        grew = true;
      }
    }
  }
  return scope;
}

/** Progresso = tarefas concluídas / tarefas do projeto e dos subprojetos (arquivadas e da caixa de entrada não contam). */
export function projectProgress(id: string, projects: ProjectRecord[], tasks: TaskRecord[]): { done: number; total: number; ratio: number } {
  const scope = projectScope(id, projects);
  let done = 0;
  let total = 0;
  for (const t of tasks) {
    if (t.deleted_at || !t.project_id || !scope.has(t.project_id)) continue;
    if (t.status === 'done') {
      done += 1;
      total += 1;
    } else if (t.status === 'todo' || t.status === 'in_progress') {
      total += 1;
    }
  }
  return { done, total, ratio: total === 0 ? 0 : done / total };
}

export const PROJECT_COLORS = ['#2f6fed', '#0f8f7a', '#c2410c', '#b4235a', '#7c3aed', '#a16207', '#475569', '#15803d'] as const;
export const PROJECT_ICONS = ['Folder', 'GraduationCap', 'BookOpen', 'Briefcase', 'House', 'Heart', 'Dumbbell', 'Plane', 'ShoppingCart', 'Code', 'Music', 'Palette', 'Wallet'] as const;
