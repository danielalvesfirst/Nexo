import { useToasts } from '../app/hooks.ts';
import { dismissToast } from '../lib/toast.ts';

export function Toaster() {
  const toasts = useToasts();
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="nexo-rise pointer-events-auto flex items-center gap-4 rounded-md bg-ink px-4 py-3 text-sm text-paper shadow-lg"
        >
          <span>{t.message}</span>
          {t.actionLabel && (
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => {
                t.onAction?.();
                dismissToast(t.id);
              }}
            >
              {t.actionLabel}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
