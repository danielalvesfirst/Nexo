import { Monitor, Moon, Sun } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useThemePreference } from '../app/hooks.ts';
import { setThemePreference } from '../lib/theme.ts';
import type { ThemePreference } from '../lib/theme.ts';

const OPTIONS: { value: ThemePreference; label: string; icon: LucideIcon }[] = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Sistema', icon: Monitor },
];

export function ThemeSwitch() {
  const current = useThemePreference();
  return (
    <div role="radiogroup" aria-label="Tema" className="inline-flex rounded-md border border-line-strong p-0.5">
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={current === value}
          onClick={() => setThemePreference(value)}
          className={`flex min-h-10 items-center gap-1.5 rounded px-3 text-sm font-semibold transition-colors ${
            current === value ? 'bg-mark text-mark-ink' : 'text-ink-2 hover:bg-sunk'
          }`}
        >
          <Icon size={16} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}
