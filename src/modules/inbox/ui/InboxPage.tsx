import { useLiveQuery } from 'dexie-react-hooks';
import { Trash2 } from 'lucide-react';
import { Button, EmptyState } from '../../../components/ui.tsx';
import { errorMessage } from '../../../lib/errors.ts';
import { formatRelative } from '../../../lib/format.ts';
import { showToast } from '../../../lib/toast.ts';
import { tasks } from '../../tasks/service.ts';
import { useOpenTask } from '../../tasks/ui/useOpenTask.ts';
import { listInbox } from '../repository.ts';
import { removeInboxItem, restoreInboxItem } from '../service.ts';
import { CaptureForm } from './CaptureForm.tsx';

export function InboxPage() {
  const items = useLiveQuery(listInbox, [], undefined); // undefined = ainda carregando
  const openTask = useOpenTask();

  async function toTask(id: string) {
    try {
      await tasks.convertInboxItem(id);
      openTask(id); // abre o editor para dar prazo, projeto etc.
    } catch (error) {
      showToast(errorMessage(error));
    }
  }

  async function remove(id: string) {
    await removeInboxItem(id);
    showToast('Item removido.', { actionLabel: 'Desfazer', onAction: () => void restoreInboxItem(id) });
  }

  return (
    <>
      <h1 className="text-4xl">Caixa de entrada</h1>
      <p className="mt-3 text-ink-2">Anote agora, decida depois. Tudo que você anota cai aqui até ganhar um destino.</p>

      <div className="mt-8">
        <CaptureForm variant="line" />
      </div>

      <div className="mt-8">
        {items === undefined ? (
          <p className="py-10 text-center text-ink-3" role="status">
            Carregando…
          </p>
        ) : items.length === 0 ? (
          <EmptyState title="Nada esperando por você">Anote qualquer coisa que passar pela cabeça. Você organiza depois.</EmptyState>
        ) : (
          <ul className="border-t border-line">
            {items.map((item) => (
              <li key={item.id} className="group flex items-start gap-3 border-b border-line py-3.5 hover:bg-sunk/60">
                <div className="min-w-0 flex-1">
                  <p className="break-words">{item.title}</p>
                  <p className="mt-0.5 text-sm text-ink-3">{formatRelative(item.created_at)}</p>
                </div>
                <Button variant="quiet" className="shrink-0 px-3 text-sm" onClick={() => void toTask(item.id)} aria-label={`Virar tarefa: ${item.title}`}>
                  Virar tarefa
                </Button>
                <button
                  type="button"
                  onClick={() => void remove(item.id)}
                  aria-label={`Remover "${item.title}"`}
                  title="Remover"
                  className="grid size-11 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-sunk hover:text-bad md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100"
                >
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
