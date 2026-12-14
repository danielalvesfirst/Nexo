import { describe, expect, it } from 'vitest';
import { formatRelative, greeting } from './format.ts';

const NOW = Date.parse('2026-11-28T12:00:00.000Z');

describe('formatRelative', () => {
  it('fala como gente', () => {
    expect(formatRelative('2026-11-28T11:59:40.000Z', NOW)).toBe('agora');
    expect(formatRelative('2026-11-28T11:55:00.000Z', NOW)).toBe('há 5 minutos');
    expect(formatRelative('2026-11-28T09:00:00.000Z', NOW)).toBe('há 3 horas');
    expect(formatRelative('2026-11-27T12:00:00.000Z', NOW)).toBe('ontem');
  });
  it('a saudação usa a hora do fuso do app (Brasília), não a do UTC', () => {
    expect(greeting(new Date('2026-11-28T04:00:00.000Z'))).toBe('Boa madrugada'); // 01h
    expect(greeting(new Date('2026-11-28T12:00:00.000Z'))).toBe('Bom dia'); // 09h
    expect(greeting(new Date('2026-11-28T17:00:00.000Z'))).toBe('Boa tarde'); // 14h
    expect(greeting(new Date('2026-11-28T22:00:00.000Z'))).toBe('Boa noite'); // 19h
  });
});
