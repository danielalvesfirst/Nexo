import { APP_TIMEZONE } from './time.ts';

/** "agora", "há 5 minutos", "ontem"... e a data curta depois de uma semana. */
export function formatRelative(iso: string, now: number = Date.now()): string {
  const diff = Math.round((Date.parse(iso) - now) / 1000); // negativo = passado
  const abs = Math.abs(diff);
  if (abs < 45) return 'agora';
  const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 7 * 86_400) return rtf.format(Math.round(diff / 86_400), 'day');
  return new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', timeZone: APP_TIMEZONE }).format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIMEZONE }).format(new Date(iso));
}

/** "sábado, 28 de novembro" */
export function formatToday(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: APP_TIMEZONE }).format(date);
}

export function greeting(date: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: APP_TIMEZONE }).format(date));
  return hour < 5 ? 'Boa madrugada' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
}
