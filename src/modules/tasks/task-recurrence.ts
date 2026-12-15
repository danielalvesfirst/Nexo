import { addDays } from '../../lib/dates.ts';
import { occurrenceDates, parseRule, serializeRule } from '../agenda/recurrence.ts';

export interface NextTask {
  /** Prazo da próxima tarefa (AAAA-MM-DD). */
  due: string;
  /** Regra que a próxima tarefa carrega (com o COUNT já descontado). */
  rule: string;
}

/**
 * Quando a tarefa que se repete é concluída, a próxima vence na primeira data da regra DEPOIS do prazo
 * e DEPOIS de hoje (concluir com atraso não cria uma tarefa que já nasce atrasada).
 * Com "N vezes" (COUNT), cada conclusão gasta uma: a última não gera próxima. Devolve null quando a série acabou.
 * Lança RuleError (mensagem em português) se a regra for inválida.
 */
export function nextTaskDue(ruleText: string, due: string, today: string): NextTask | null {
  const rule = parseRule(ruleText);
  let remaining: number | null = null;
  if (rule.count !== null) {
    if (rule.count <= 1) return null;
    remaining = rule.count - 1;
  }
  const after = due > today ? due : today;
  const span = Math.min(3000 * rule.interval, 36_500); // ~8 anos: cobre até o 29 de fevereiro
  const found = occurrenceDates({ ...rule, count: null }, due, addDays(after, 1), addDays(after, span))[0];
  if (!found) return null;
  return { due: found, rule: serializeRule({ ...rule, count: remaining }) };
}
