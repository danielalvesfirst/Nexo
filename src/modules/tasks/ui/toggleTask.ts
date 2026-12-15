import { errorMessage } from '../../../lib/errors.ts';
import { formatShortDate } from '../../../lib/dates.ts';
import { dateInZone } from '../../../lib/time.ts';
import { showToast } from '../../../lib/toast.ts';
import type { TaskRecord } from '../../../types/records.ts';
import { tasks } from '../service.ts';

/** O círculo da tarefa: conclui (com "Desfazer" e, se ela se repete, o aviso da próxima) ou reabre. Usado em todas as telas. */
export async function toggleTask(task: TaskRecord): Promise<void> {
  const previous = task.status;
  try {
    if (previous === 'done') {
      await tasks.updateTask(task.id, { status: 'todo' });
      return;
    }
    const { next } = await tasks.completeTask(task.id);
    const message = next?.due_date ? `Tarefa concluída. A próxima vence em ${formatShortDate(next.due_date, dateInZone())}.` : 'Tarefa concluída.';
    showToast(message, { actionLabel: 'Desfazer', onAction: () => void tasks.updateTask(task.id, { status: previous }) });
  } catch (error) {
    showToast(errorMessage(error));
  }
}
