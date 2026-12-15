import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, Folder, Inbox, ListChecks, MoreHorizontal, PanelLeft, Plus, Settings, Sun } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useSyncStatus } from '../app/hooks.ts';
import { signOut } from '../app/session-store.ts';
import { listInbox } from '../modules/inbox/repository.ts';
import { ReminderHost } from '../modules/reminders/ui/ReminderHost.tsx';
import { TaskEditorHost } from '../modules/tasks/ui/TaskEditor.tsx';
import { CaptureDialog } from './CaptureDialog.tsx';
import { NexoMark } from './NexoMark.tsx';
import { SyncStatusButton } from './SyncStatusButton.tsx';
import { Toaster } from './Toaster.tsx';
import { Button } from './ui.tsx';

interface NavItem {
  to: string;
  label: string;
  short: string;
  icon: LucideIcon;
  end?: boolean;
}

// Cada fase acrescenta itens aqui (Agenda, Hábitos, Estudos...).
const NAV: NavItem[] = [
  { to: '/', label: 'Hoje', short: 'Hoje', icon: Sun, end: true },
  { to: '/inbox', label: 'Caixa de entrada', short: 'Caixa', icon: Inbox },
  { to: '/tasks', label: 'Tarefas', short: 'Tarefas', icon: ListChecks },
  { to: '/agenda', label: 'Agenda', short: 'Agenda', icon: CalendarDays },
  { to: '/projects', label: 'Projetos', short: 'Projetos', icon: Folder },
  { to: '/settings', label: 'Configurações', short: 'Ajustes', icon: Settings },
];
const byPath = (to: string) => NAV.find((n) => n.to === to) as NavItem;
const MORE_PATHS = ['/mais', '/inbox', '/projects', '/settings'];
const COLLAPSE_KEY = 'nexo.sidebar.collapsed';

function Badge({ n }: { n: number | undefined }) {
  if (!n) return null;
  return <span className="ml-auto min-w-6 rounded-full bg-ink px-1.5 text-center text-xs font-bold leading-5 text-paper">{n}</span>;
}

function Tab({ active, icon: Icon, label, badge }: { active: boolean; icon: LucideIcon; label: string; badge?: number }) {
  return (
    <>
      <span className={`relative rounded-full px-4 py-1 ${active ? 'bg-mark text-mark-ink' : ''}`}>
        <Icon size={20} aria-hidden="true" />
        {!!badge && (
          <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-ink px-1 text-center text-[10px] font-bold leading-4 text-paper">{badge}</span>
        )}
      </span>
      {label}
    </>
  );
}

const TAB_CLASS = 'flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold text-ink-2';

export function AppShell() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [captureOpen, setCaptureOpen] = useState(false);
  const status = useSyncStatus();
  const location = useLocation();
  const inboxCount = useLiveQuery(async () => (await listInbox()).length, [], 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setCaptureOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* sem armazenamento: vale só agora */
      }
      return !c;
    });
  };

  const sideLink = (collapsedNow: boolean) => ({ isActive }: { isActive: boolean }) =>
    `flex min-h-11 items-center gap-3 rounded-md px-3 text-[15px] font-semibold transition-colors ${
      collapsedNow ? 'justify-center px-0' : ''
    } ${isActive ? 'bg-mark text-mark-ink' : 'text-ink-2 hover:bg-sunk hover:text-ink'}`;
  const moreActive = MORE_PATHS.some((p) => location.pathname.startsWith(p));
  const left = [byPath('/'), byPath('/tasks')];

  return (
    <div className="min-h-dvh md:flex">
      <aside
        aria-label="Menu lateral"
        className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line md:flex ${collapsed ? 'w-[76px]' : 'w-64'}`}
      >
        <div className={`flex items-center gap-2.5 px-5 pb-5 pt-7 text-ink ${collapsed ? 'justify-center px-0' : ''}`}>
          <NexoMark size={collapsed ? 30 : 28} />
          {!collapsed && <span className="font-serif text-2xl font-semibold tracking-tight">nexo</span>}
        </div>
        <div className="px-3">
          <Button onClick={() => setCaptureOpen(true)} className={collapsed ? 'w-full px-0' : 'w-full'} aria-label="Anotar" title="Anotar (Alt+N)">
            <Plus size={18} aria-hidden="true" />
            {!collapsed && 'Anotar'}
          </Button>
        </div>
        <nav aria-label="Principal" className="mt-5 flex-1 overflow-y-auto px-3">
          <ul className="flex flex-col gap-1">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink to={to} end={end} className={sideLink(collapsed)} title={collapsed ? label : undefined} aria-label={collapsed ? label : undefined}>
                  <Icon size={19} aria-hidden="true" />
                  {!collapsed && <span>{label}</span>}
                  {!collapsed && to === '/inbox' && <Badge n={inboxCount} />}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className={`flex gap-1 border-t border-line p-3 ${collapsed ? 'flex-col items-center' : 'items-center justify-between'}`}>
          <SyncStatusButton compact={collapsed} />
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? 'Expandir o menu' : 'Recolher o menu'}
            title={collapsed ? 'Expandir o menu' : 'Recolher o menu'}
            className="grid size-11 place-items-center rounded-md text-ink-2 hover:bg-sunk hover:text-ink"
          >
            <PanelLeft size={19} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {status.state === 'auth' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-mark px-5 py-3 text-sm text-mark-ink" role="alert">
            <span>Sua sessão expirou. Seus dados continuam salvos aqui; entre de novo para sincronizar.</span>
            <button type="button" onClick={() => void signOut()} className="font-bold underline underline-offset-2">
              Entrar de novo
            </button>
          </div>
        )}
        <main className="mx-auto w-full max-w-4xl px-5 pb-32 pt-8 md:px-10 md:pb-20 md:pt-14">
          <div className="mx-auto max-w-2xl lg:max-w-none">
            <Outlet />
          </div>
        </main>
      </div>

      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-5 items-end px-1">
          {left.map(({ to, short, icon, end }) => (
            <li key={to}>
              <NavLink to={to} end={end} className={TAB_CLASS}>
                {({ isActive }) => <Tab active={isActive} icon={icon} label={short} />}
              </NavLink>
            </li>
          ))}
          <li className="flex justify-center pb-2">
            <button
              type="button"
              onClick={() => setCaptureOpen(true)}
              aria-label="Anotar"
              className="-mt-5 grid size-14 place-items-center rounded-full bg-accent text-accent-ink shadow-lg"
            >
              <Plus size={26} aria-hidden="true" />
            </button>
          </li>
          <li>
            <NavLink to="/agenda" className={TAB_CLASS}>
              {({ isActive }) => <Tab active={isActive} icon={CalendarDays} label="Agenda" />}
            </NavLink>
          </li>
          <li>
            <Link to="/mais" className={TAB_CLASS}>
              <Tab active={moreActive} icon={MoreHorizontal} label="Mais" badge={inboxCount} />
            </Link>
          </li>
        </ul>
      </nav>

      <CaptureDialog open={captureOpen} onClose={() => setCaptureOpen(false)} />
      <TaskEditorHost />
      <ReminderHost />
      <Toaster />
    </div>
  );
}
