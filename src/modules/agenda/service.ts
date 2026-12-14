import { store } from '../../lib/app.ts';
import { getRecordContext } from '../../services/session.ts';
import { createEventsService } from './event-service.ts';

/** O serviço da agenda ligado ao banco local do app. As telas só chamam isto. */
export const agenda = createEventsService({ store, context: () => getRecordContext(store) });
