import 'fake-indexeddb/auto';
import { NexoDB, createDexieStorage } from './dexie-storage.ts';
import { describeStore } from './store-contract.ts';

// O Dexie tem que se comportar exatamente como o storage em memória (mesmos testes do store).
let n = 0;
describeStore('Dexie (fake-indexeddb)', () => createDexieStorage(new NexoDB(`teste-${++n}`)));
