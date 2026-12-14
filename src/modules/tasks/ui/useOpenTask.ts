import { useSearchParams } from 'react-router-dom';

/** Abre o editor de uma tarefa (o id vai na URL: o botão voltar fecha, e dá para abrir de qualquer tela). */
export function useOpenTask(): (id: string) => void {
  const [, setParams] = useSearchParams();
  return (id) =>
    setParams((p) => {
      p.set('tarefa', id);
      return p;
    });
}
