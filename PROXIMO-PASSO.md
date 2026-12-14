# NEXO — próximo passo: Fase 2, parte 3 (Hoje + lembretes + recorrência de tarefas)

> Cole este arquivo inteiro no início de um chat novo, junto com o zip `nexo-fase-2b.zip`.

## Estado (feito e testado)
- Fase 1: login, banco local (Dexie), sincronização, caixa de entrada, tema, PWA, exportar/importar.
- Fase 2a: tarefas (lista, prazo, prioridade, Kanban), filtros salvos, subtarefas, etiquetas, projetos.
- **Fase 2b (esta entrega): Agenda.** Eventos com hora ou de dia inteiro, vários dias, repetição (RRULE: diária, semanal com dias, mensal, anual, intervalo, COUNT/UNTIL), mudar/cancelar/mover só uma data, "esta e as próximas". Visão de mês + lista do dia.
- Verificação: `npm test` = 159 testes passando · `npm run typecheck` limpo · `npm run build` ok.
- Correção junto: o adaptador do Dexie usava funções `async` nativas dentro da transação (fechava antes da hora ao gravar 2+ registros). Agora usa promessas do Dexie. Também resolvi o erro de tipos do Dexie 4.4.

## Onde está o código novo
- `src/modules/agenda/recurrence.ts` (regra RRULE), `domain.ts` (expandir ocorrências + exceções), `event-service.ts` (criar/editar/cancelar, validações em português), `ui/AgendaPage.tsx`, `ui/EventEditor.tsx`.
- Tabelas `events` e `event_exceptions` já existiam no servidor e no Dexie: **sem migration nova**.
- Mobile: barra inferior agora é Hoje · Tarefas · + · Agenda · Mais (Caixa de entrada foi para "Mais", com o contador no ícone).

## Tarefa da próxima sessão (2c)
1. **Painel Hoje** (`src/pages/TodayPage.tsx`): eventos do dia (`expandEvents`) + tarefas com prazo hoje/atrasadas + caixa de entrada.
2. **Lembretes** (tabela `reminders` já existe): `target_type` 'task'|'event', `offset_minutes`, `remind_at` (UTC) recalculado pelo serviço quando o alvo muda; `notified_at` evita aviso repetido entre aparelhos. Avisar com a Notification API enquanto o app está aberto (sem push de servidor).
3. **Recorrência de tarefas** (`tasks.recurrence_rule`): reaproveitar `parseRule/occurrenceDates`; ao concluir, criar a próxima tarefa.
4. Testes no mesmo estilo (`createMemoryStorage` + relógio `at(min)`), mensagens em português, tudo em arquivo pronto para o GitHub + um novo `PROXIMO-PASSO.md`.

## Regras do projeto (manter)
- Tudo em português. Nada é apagado de verdade (exclusão lógica). Datas `AAAA-MM-DD`, instantes UTC ISO com milissegundos; fuso do app `America/Sao_Paulo`.
- Registro por chave natural usa UUID v5 (ver `src/lib/ids.ts`).
- Não ampliar escopo sem pedir. Rodar `npm test`, `npm run typecheck` e `npm run build` antes de entregar.

## Ainda não feito (ideias, não prioridade)
- Categorias/cores de evento (tabela `categories` existe); visão de semana; arrastar evento para outro dia.
