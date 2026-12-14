import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../lib/app.ts';
import type { EventExceptionRecord, EventRecord } from '../../../types/records.ts';
import { expandEvents } from '../domain.ts';
import type { Occurrence } from '../domain.ts';

/** Ocorrências do período, atualizadas sozinhas a cada gravação (inclusive as que chegam do servidor). */
export function useOccurrences(from: string, to: string): Occurrence[] | undefined {
  return useLiveQuery(
    async () =>
      expandEvents(
        (await db.table('events').toArray()) as EventRecord[],
        (await db.table('event_exceptions').toArray()) as EventExceptionRecord[],
        from,
        to,
      ),
    [from, to],
    undefined,
  );
}
