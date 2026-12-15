import { useState } from 'react';
import { Button } from '../../../components/ui.tsx';
import { noticePermission, requestNoticePermission } from '../../../lib/notify.ts';

/** Frase curta sobre os avisos do sistema neste aparelho, com o botão para ativar quando ainda dá. */
export function NoticePermission({ compact = false }: { compact?: boolean }) {
  const [permission, setPermission] = useState(noticePermission());
  if (permission === 'granted') {
    return compact ? null : <p className="text-ink-2">Os avisos do sistema estão ativos neste aparelho.</p>;
  }
  if (permission === 'unsupported') {
    return <p className="text-sm text-ink-3">Este navegador não mostra avisos do sistema; o NEXO avisa dentro do app.</p>;
  }
  if (permission === 'denied') {
    return <p className="text-sm text-ink-3">Os avisos do sistema estão bloqueados para este site. Libere nas configurações do navegador para recebê-los com o app em segundo plano.</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-ink-2">Para ser avisado com o app em segundo plano, permita os avisos do sistema.</p>
      <Button variant="outline" onClick={() => void requestNoticePermission().then(setPermission)}>
        Ativar neste aparelho
      </Button>
    </div>
  );
}
