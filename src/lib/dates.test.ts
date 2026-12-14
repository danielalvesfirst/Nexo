import { describe, expect, it } from 'vitest';
import { addDays, addMonths, diffDays, formatDueLabel, isDate, weekdayOf } from './dates.ts';
import { utcIsoToZoned, zonedToUtcIso } from './zoned.ts';

describe('datas', () => {
  it('valida só dias que existem', () => {
    expect(isDate('2028-02-29')).toBe(true);
    expect(isDate('2027-02-29')).toBe(false);
    expect(isDate('2026-11-31')).toBe(false);
    expect(isDate('28/11/2026')).toBe(false);
  });
  it('soma dias atravessando mês, ano e bissexto', () => {
    expect(addDays('2026-11-28', 3)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-11-28', -28)).toBe('2026-10-31');
    expect(diffDays('2026-11-28', '2026-12-24')).toBe(26);
    expect(diffDays('2026-11-28', '2026-11-25')).toBe(-3);
  });
  it('soma meses sem estourar o fim do mês', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2026-03-15', -3)).toBe('2025-12-15');
    expect(addMonths('2026-12-10', 1)).toBe('2027-01-10');
  });
  it('dia da semana', () => {
    expect(weekdayOf('2026-11-28')).toBe(6); // sábado
    expect(weekdayOf('2026-11-29')).toBe(0); // domingo
  });
  it('rótulo do prazo', () => {
    const today = '2026-11-28';
    expect(formatDueLabel('2026-11-28', today)).toEqual({ text: 'Hoje', tone: 'today' });
    expect(formatDueLabel('2026-11-29', today)).toEqual({ text: 'Amanhã', tone: 'soon' });
    expect(formatDueLabel('2026-11-27', today)).toEqual({ text: 'Ontem', tone: 'overdue' });
    expect(formatDueLabel('2026-11-25', today)).toEqual({ text: 'há 3 dias', tone: 'overdue' });
    expect(formatDueLabel('2026-12-01', today)).toEqual({ text: 'ter', tone: 'soon' });
    expect(formatDueLabel('2026-12-24', today)).toEqual({ text: '24 dez', tone: 'normal' });
    expect(formatDueLabel('2027-01-05', today)).toEqual({ text: '5 jan 2027', tone: 'normal' });
  });
});

describe('fuso do app', () => {
  it('converte horário de Brasília para UTC e volta', () => {
    expect(zonedToUtcIso('2026-11-28', '09:00')).toBe('2026-11-28T12:00:00.000Z');
    expect(utcIsoToZoned('2026-11-28T12:00:00.000Z')).toEqual({ date: '2026-11-28', time: '09:00' });
    expect(utcIsoToZoned('2026-11-28T02:30:00.000Z')).toEqual({ date: '2026-11-27', time: '23:30' }); // outro dia no fuso
    expect(zonedToUtcIso('2026-11-27', '23:30')).toBe('2026-11-28T02:30:00.000Z');
  });
  it('respeita o horário de verão que o Brasil tinha até 2018', () => {
    expect(zonedToUtcIso('2018-12-01', '12:00')).toBe('2018-12-01T14:00:00.000Z'); // UTC-2
    expect(zonedToUtcIso('2019-12-01', '12:00')).toBe('2019-12-01T15:00:00.000Z'); // UTC-3
  });
});
