import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { db } from '../../../lib/app.ts';
import { showSystemNotice } from '../../../lib/notify.ts';
import { showToast } from '../../../lib/toast.ts';
import { reminders } from '../service.ts';

const CHECK_EVERY_MS = 30_000;

/** Acompanha os dados que mexem no horário dos avisos: muda quando qualquer um deles é gravado (aqui ou vindo do servidor). */
function useStamp(): string {
  return useLiveQuery(
    async () => {
      let latest = '';
      for (const table of ['tasks', 'events', 'event_exceptions', 'reminders']) {
        const last = (await db.table(table).orderBy('updated_at').last()) as { updated_at: string } | undefined;
        if (last && last.updated_at > latest) latest = last.updated_at;
      }
      return latest;
    },
    [],
    '',
  );
}

/**
 * Sem tela: de tempos em tempos (e a cada gravação) acerta os horários e mostra os avisos que chegaram na hora.
 * Mostra sempre um aviso na tela; com o app em segundo plano e a permissão dada, também o aviso do sistema.
 */
export function ReminderHost() {
  const stamp = useStamp();

  useEffect(() => {
    let stopped = false;
    async function check() {
      try {
        const due = await reminders.takeDue();
        if (stopped) return;
        for (const d of due) {
          showToast(`${d.title}. ${d.body}`, { ms: 20_000 });
          if (document.visibilityState !== 'visible') void showSystemNotice(d.title, d.body, d.id);
        }
      } catch {
        /* sem sessão ou banco ocupado: tenta de novo no próximo ciclo */
      }
    }
    void check();
    const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [stamp]);

  return null;
}
