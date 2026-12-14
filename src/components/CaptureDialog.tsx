import { useEffect, useRef } from 'react';
import { CaptureForm } from '../modules/inbox/ui/CaptureForm.tsx';

/** Janela de captura rápida: folha embaixo no celular, janela no centro no notebook. */
export function CaptureDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // clique fora
      }}
      aria-labelledby="capture-title"
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/45 max-md:mx-0 max-md:mb-0 max-md:mt-auto max-md:w-full max-md:max-w-none max-md:rounded-b-none"
    >
      <div className="nexo-rise p-5 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <h2 id="capture-title" className="mb-3 text-xl">
          Anotar
        </h2>
        {open && <CaptureForm variant="box" autoFocus onDone={onClose} />}
      </div>
    </dialog>
  );
}
