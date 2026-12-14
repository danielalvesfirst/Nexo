import { describe, expect, it } from 'vitest';
import { backoffDelay } from './service.ts';

describe('backoffDelay', () => {
  it('dobra a cada falha e para em 5 minutos', () => {
    expect([1, 2, 3, 4].map(backoffDelay)).toEqual([5_000, 10_000, 20_000, 40_000]);
    expect(backoffDelay(7)).toBe(300_000);
    expect(backoffDelay(50)).toBe(300_000);
  });
});
