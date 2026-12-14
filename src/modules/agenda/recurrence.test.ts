import { describe, expect, it } from 'vitest';
import { RuleError, describeRule, occurrenceDates, parseRule, serializeRule } from './recurrence.ts';

const dates = (rule: string, start: string, from: string, to: string) => occurrenceDates(parseRule(rule), start, from, to);

describe('ler e escrever a regra', () => {
  it('lê e devolve em forma canônica', () => {
    expect(serializeRule(parseRule('rrule:freq=weekly;byday=we,mo;interval=2'))).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE');
    expect(serializeRule(parseRule('FREQ=DAILY'))).toBe('FREQ=DAILY');
    expect(serializeRule(parseRule('FREQ=MONTHLY;BYMONTHDAY=15;UNTIL=2027-03-01'))).toBe('FREQ=MONTHLY;BYMONTHDAY=15;UNTIL=20270301');
  });

  it('recusa o que não suporta, com mensagem em português', () => {
    const msg = (t: string) => { try { parseRule(t); } catch (e) { return e instanceof RuleError ? e.message : 'OUTRO'; } return 'não falhou'; };
    expect(msg('FREQ=HOURLY')).toBe('Repetição não suportada.');
    expect(msg('INTERVAL=2')).toBe('Repetição sem frequência.');
    expect(msg('FREQ=DAILY;INTERVAL=0')).toMatch(/intervalo/);
    expect(msg('FREQ=DAILY;COUNT=3;UNTIL=2026-12-31')).toMatch(/os dois/);
    expect(msg('FREQ=DAILY;BYDAY=MO')).toMatch(/semanal/);
    expect(msg('FREQ=WEEKLY;BYMONTHDAY=3')).toMatch(/mensal/);
    expect(msg('FREQ=WEEKLY;BYSETPOS=1')).toBe('Repetição não suportada.');
    expect(msg('FREQ=WEEKLY;BYDAY=XX')).toMatch(/Dia da semana/);
    expect(msg('FREQ=DAILY;UNTIL=2026-02-30')).toMatch(/Data final/);
  });
});

describe('datas das ocorrências', () => {
  it('diária, com intervalo e dentro do período pedido', () => {
    expect(dates('FREQ=DAILY', '2026-12-01', '2026-12-03', '2026-12-05')).toEqual(['2026-12-03', '2026-12-04', '2026-12-05']);
    expect(dates('FREQ=DAILY;INTERVAL=3', '2026-12-01', '2026-12-01', '2026-12-12')).toEqual(['2026-12-01', '2026-12-04', '2026-12-07', '2026-12-10']);
  });

  it('semanal sem BYDAY repete no dia da semana do início', () => {
    // 2026-12-02 é quarta
    expect(dates('FREQ=WEEKLY', '2026-12-02', '2026-12-01', '2026-12-24')).toEqual(['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23']);
  });

  it('semanal com vários dias e intervalo de 2 semanas', () => {
    expect(dates('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR', '2026-12-01', '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-01', '2026-12-04', '2026-12-14', '2026-12-18', '2026-12-28',
    ]);
  });

  it('a data de início conta como 1ª ocorrência mesmo fora do BYDAY, e COUNT a inclui', () => {
    // 2026-12-02 é quarta; a regra diz só segunda
    expect(dates('FREQ=WEEKLY;BYDAY=MO;COUNT=3', '2026-12-02', '2026-12-01', '2027-02-01')).toEqual(['2026-12-02', '2026-12-07', '2026-12-14']);
  });

  it('COUNT e UNTIL encerram a série', () => {
    expect(dates('FREQ=DAILY;COUNT=3', '2026-12-01', '2026-12-01', '2027-12-31')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(dates('FREQ=DAILY;UNTIL=2026-12-02', '2026-12-01', '2026-12-01', '2027-12-31')).toEqual(['2026-12-01', '2026-12-02']);
    // COUNT é contado desde o início, mesmo se o período pedido começa depois
    expect(dates('FREQ=DAILY;COUNT=5', '2026-12-01', '2026-12-04', '2026-12-31')).toEqual(['2026-12-04', '2026-12-05']);
  });

  it('mensal: mesmo dia do mês; dia 31 pula os meses curtos', () => {
    expect(dates('FREQ=MONTHLY', '2026-01-15', '2026-01-01', '2026-04-30')).toEqual(['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15']);
    expect(dates('FREQ=MONTHLY', '2026-01-31', '2026-01-01', '2026-06-30')).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
    expect(dates('FREQ=MONTHLY;BYMONTHDAY=5', '2026-01-20', '2026-01-01', '2026-03-31')).toEqual(['2026-01-20', '2026-02-05', '2026-03-05']);
  });

  it('anual: 29 de fevereiro só nos bissextos', () => {
    expect(dates('FREQ=YEARLY', '2028-02-29', '2028-01-01', '2036-12-31')).toEqual(['2028-02-29', '2032-02-29', '2036-02-29']);
    expect(dates('FREQ=YEARLY', '2026-03-10', '2026-01-01', '2028-12-31')).toEqual(['2026-03-10', '2027-03-10', '2028-03-10']);
  });

  it('pular direto para um período distante dá o mesmo resultado que contar desde o início', () => {
    const rules = ['FREQ=DAILY;INTERVAL=3', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH', 'FREQ=MONTHLY;INTERVAL=2', 'FREQ=YEARLY;INTERVAL=2'];
    for (const r of rules) {
      const all = dates(r, '2020-02-04', '2020-02-04', '2030-12-31');
      const part = dates(r, '2020-02-04', '2027-06-01', '2028-06-30');
      expect(part).toEqual(all.filter((d) => d >= '2027-06-01' && d <= '2028-06-30'));
    }
  });

  it('período fora da série devolve vazio', () => {
    expect(dates('FREQ=DAILY', '2026-12-10', '2026-12-01', '2026-12-09')).toEqual([]);
    expect(dates('FREQ=DAILY;UNTIL=2026-12-05', '2026-12-01', '2026-12-06', '2026-12-31')).toEqual([]);
  });
});

describe('texto para a tela', () => {
  it('descreve a regra em português', () => {
    expect(describeRule(parseRule('FREQ=DAILY'))).toBe('Todo dia');
    expect(describeRule(parseRule('FREQ=WEEKLY;BYDAY=MO,WE'))).toBe('Toda semana (seg, qua)');
    expect(describeRule(parseRule('FREQ=MONTHLY;INTERVAL=2;COUNT=4'))).toBe('A cada 2 meses, 4 vezes');
    expect(describeRule(parseRule('FREQ=YEARLY;UNTIL=2030-05-01'))).toBe('Todo ano, até 01/05/2030');
  });
});
