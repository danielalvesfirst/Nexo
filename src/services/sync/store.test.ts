import { createMemoryStorage } from './memory-storage.ts';
import { describeStore } from './store-contract.ts';

describeStore('memória', createMemoryStorage);
