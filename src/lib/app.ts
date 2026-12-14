import { createDexieStorage, NexoDB } from '../services/sync/dexie-storage.ts';
import { createSyncEngine } from '../services/sync/engine.ts';
import { createHttpTransport } from '../services/sync/http-transport.ts';
import { createSyncService } from '../services/sync/service.ts';
import { createSyncStore } from '../services/sync/store.ts';
import { getToken } from '../services/session.ts';

/** As peças do app, criadas uma vez. */
export const db = new NexoDB();
export const store = createSyncStore(createDexieStorage(db));
export const engine = createSyncEngine({
  store,
  transport: createHttpTransport(),
  getToken: () => getToken(store),
});
export const syncService = createSyncService(engine);
store.setOnWrite(() => syncService.notifyWrite());
