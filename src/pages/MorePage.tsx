import { ChevronRight, Folder, Inbox, Settings } from 'lucide-react';
import { Link } from 'react-router-dom';

const LINKS = [
  { to: '/inbox', label: 'Caixa de entrada', hint: 'O que você anotou e ainda não organizou', icon: Inbox },
  { to: '/projects', label: 'Projetos', hint: 'Agrupe tarefas por assunto', icon: Folder },
  { to: '/settings', label: 'Configurações', hint: 'Sincronização, aparência, backup e conta', icon: Settings },
];

/** No celular, o que não cabe na barra inferior. */
export function MorePage() {
  return (
    <>
      <h1 className="text-4xl">Mais</h1>
      <ul className="mt-8 border-t border-line">
        {LINKS.map(({ to, label, hint, icon: Icon }) => (
          <li key={to} className="border-b border-line">
            <Link to={to} className="flex min-h-16 items-center gap-4 py-3 hover:bg-sunk/60">
              <Icon size={22} className="shrink-0 text-ink-2" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{label}</span>
                <span className="block text-sm text-ink-3">{hint}</span>
              </span>
              <ChevronRight size={20} className="text-ink-3" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
