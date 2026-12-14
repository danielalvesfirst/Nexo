import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/AppShell.tsx';
import { NexoMark } from '../components/NexoMark.tsx';
import { watchSystemTheme } from '../lib/theme.ts';
import { AgendaPage } from '../modules/agenda/ui/AgendaPage.tsx';
import { InboxPage } from '../modules/inbox/ui/InboxPage.tsx';
import { ProjectsPage } from '../modules/projects/ui/ProjectsPage.tsx';
import { TasksPage } from '../modules/tasks/ui/TasksPage.tsx';
import { LoginPage } from '../pages/LoginPage.tsx';
import { MorePage } from '../pages/MorePage.tsx';
import { SettingsPage } from '../pages/SettingsPage.tsx';
import { TodayPage } from '../pages/TodayPage.tsx';
import { useSession } from './hooks.ts';
import { loadSession } from './session-store.ts';

export function App() {
  const session = useSession();
  useEffect(() => {
    void loadSession();
    return watchSystemTheme();
  }, []);

  if (!session.ready) {
    return (
      <div className="grid min-h-dvh place-items-center text-ink-3" role="status" aria-label="Abrindo o NEXO">
        <NexoMark size={44} />
      </div>
    );
  }
  return (
    <Routes>
      <Route path="/login" element={session.user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route element={session.user ? <AppShell /> : <Navigate to="/login" replace />}>
        <Route index element={<TodayPage />} />
        <Route path="inbox" element={<InboxPage />} />
        <Route path="agenda" element={<AgendaPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="mais" element={<MorePage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
