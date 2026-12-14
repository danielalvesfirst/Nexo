import { useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { Button, inputClass } from '../../../components/ui.tsx';
import { showToast } from '../../../lib/toast.ts';
import { INBOX_MAX_LENGTH } from '../domain.ts';
import { captureIdea } from '../service.ts';

/**
 * Captura rápida. "line" é a linha das páginas (você vê o item cair na lista logo abaixo);
 * "box" é a caixa do diálogo (confirma com um aviso, porque a lista não está à vista).
 */
export function CaptureForm({ variant, autoFocus = false, onDone }: { variant: 'line' | 'box'; autoFocus?: boolean; onDone?: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || text.trim() === '') return;
    setBusy(true);
    try {
      if (await captureIdea(text)) {
        setText('');
        if (variant === 'box') showToast('Anotado na caixa de entrada.');
        onDone?.();
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Não consegui anotar. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  if (variant === 'line') {
    return (
      <form onSubmit={submit} className="flex gap-2">
        <input
          className={inputClass}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Anote uma ideia, tarefa ou lembrete"
          aria-label="O que você quer anotar?"
          maxLength={INBOX_MAX_LENGTH}
          enterKeyHint="send"
          autoFocus={autoFocus}
        />
        <Button type="submit" disabled={busy || text.trim() === ''}>
          Anotar
        </Button>
      </form>
    );
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <textarea
        className={`${inputClass} resize-none`}
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Anote uma ideia, tarefa ou lembrete"
        aria-label="O que você quer anotar?"
        maxLength={INBOX_MAX_LENGTH}
        autoFocus={autoFocus}
      />
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-ink-3">Enter anota. Shift+Enter quebra a linha.</p>
        <Button type="submit" disabled={busy || text.trim() === ''}>
          Anotar
        </Button>
      </div>
    </form>
  );
}
