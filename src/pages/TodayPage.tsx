import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { formatToday, greeting } from '../lib/format.ts';
import { listInbox } from '../modules/inbox/repository.ts';
import { CaptureForm } from '../modules/inbox/ui/CaptureForm.tsx';

export function TodayPage() {
  const inboxCount = useLiveQuery(async () => (await listInbox()).length, [], undefined);
  return (
    <>
      <p className="text-ink-2">{greeting()}.</p>
      <h1 className="mt-1 text-4xl first-letter:uppercase md:text-5xl">
        <span className="hl">{formatToday()}</span>
      </h1>

      <section className="mt-10" aria-label="Anotar">
        <CaptureForm variant="line" />
      </section>

      <section className="mt-12" aria-labelledby="inbox-summary">
        <h2 id="inbox-summary" className="sr-only">
          Caixa de entrada
        </h2>
        {inboxCount === undefined ? null : inboxCount === 0 ? (
          <p className="text-ink-2">A caixa de entrada está vazia. O que você anotar acima cai lá para decidir depois.</p>
        ) : (
          <p className="text-lg">
            Você tem {inboxCount} {inboxCount === 1 ? 'item' : 'itens'} na caixa de entrada.{' '}
            <Link to="/inbox" className="font-semibold underline underline-offset-4 hover:text-ink-2">
              Abrir a caixa de entrada
            </Link>
          </p>
        )}
      </section>
    </>
  );
}
