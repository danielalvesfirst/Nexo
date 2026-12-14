import { store } from '../../lib/app.ts';
import { getRecordContext } from '../../services/session.ts';
import { createTasksService } from './task-service.ts';

/** O serviço de tarefas e projetos ligado ao banco local do app. As telas só chamam isto. */
export const tasks = createTasksService({ store, context: () => getRecordContext(store) });
