import { useCallback, useEffect, useRef } from 'react';

/** Salva depois de uma pausa na digitação. `flush` salva já (use ao fechar); ao desmontar, o que estiver pendente também é salvo. */
export function useDebouncedSave<T>(save: (value: T) => Promise<unknown>, ms = 500) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ value: T } | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    pending.current = null;
    if (p) void saveRef.current(p.value);
  }, []);

  const schedule = useCallback(
    (value: T) => {
      pending.current = { value };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, ms);
    },
    [flush, ms],
  );

  useEffect(() => flush, [flush]);
  return { schedule, flush };
}
