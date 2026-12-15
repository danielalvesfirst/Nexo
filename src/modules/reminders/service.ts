import { store } from '../../lib/app.ts';
import { getRecordContext } from '../../services/session.ts';
import { createRemindersService } from './reminder-service.ts';

/** O serviço de avisos ligado ao banco local do app. As telas só chamam isto. */
export const reminders = createRemindersService({ store, context: () => getRecordContext(store) });
