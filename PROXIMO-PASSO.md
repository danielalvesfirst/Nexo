# NEXO — próximo passo: Fase 3 (hábitos e estudos)

> Cole este arquivo inteiro no início de um chat novo, junto com o zip `nexo-fase-2c.zip`.

## Estado (feito e testado)
- Fase 1: login, banco local (Dexie), sincronização, caixa de entrada, tema, PWA, exportar/importar.
- Fase 2a: tarefas (lista, prazo, prioridade, Kanban), filtros salvos, subtarefas, etiquetas, projetos.
- Fase 2b: Agenda (eventos com hora ou dia inteiro, vários dias, repetição RRULE, mudar/cancelar uma data, "esta e as próximas").
- **Fase 2c (esta entrega):**
  - **Painel Hoje** (`src/pages/TodayPage.tsx`): agenda do dia (abre o editor do evento), tarefas atrasadas, tarefas de hoje e resumo da caixa de entrada. O dia vira sozinho à meia-noite (`useToday`).
  - **Avisos** (`src/modules/reminders/`): vários por tarefa ou evento, com antecedência (na hora até 4 semanas). Tarefa só com prazo e evento de dia inteiro avisam às 9h. Evento que se repete avisa em cada data (respeita cancelada/movida).
  - **Tarefa que se repete** (`src/modules/tasks/task-recurrence.ts`): ao concluir (círculo, editor ou Kanban) nasce a próxima.
- Verificação: `npm test` = 190 testes passando (22 arquivos) · `npm run typecheck` limpo · `npm run build` ok. Sem migration nova (a tabela `reminders` já existia).

## Decisões da 2c que a próxima sessão precisa respeitar
- **Ids fixos (UUID v5) para o que dois aparelhos podem criar offline ao mesmo tempo:** a próxima tarefa (`nextTaskId`), suas subtarefas (`nextSubtaskId`) e cada aviso (`reminderId` = alvo + antecedência). Em `src/lib/ids.ts`. Quem ressuscita um desses registros usa `upsertFixed` (renasce com `created_at = updated_at`).
- **Próxima tarefa:** primeira data da regra depois do prazo **e** depois de hoje; "N vezes" gasta uma por conclusão (a regra da próxima carrega COUNT-1); reabrir remove a próxima só se ela estiver intocada (`created_at === updated_at`). Copia título, descrição, prioridade, projeto, duração, etiquetas, subtarefas (desmarcadas) e avisos; o horário planejado acompanha o novo prazo na mesma hora do relógio.
- **Avisos = um registro por (alvo, antecedência).** `remind_at` é o **próximo** disparo. `reconcile()` (em `reminder-service.ts`) recalcula `remind_at` olhando o alvo atual, reabre o aviso (`notified_at = null`) quando o horário muda ou a série avança, e descarta em silêncio o que está mais de 6 h atrasado. Roda em qualquer aparelho (inclusive depois de chegar mudança do servidor) e só grava se algo mudou. `takeDue()` marca `notified_at` **antes** de devolver, então não repete.
- **Quem dispara:** `ReminderHost` (montado no `AppShell`) a cada 30 s, ao voltar para a aba e a cada gravação em tasks/events/event_exceptions/reminders. Mostra toast sempre e aviso do sistema só se o app estiver em segundo plano e houver permissão (`src/lib/notify.ts`, usa o service worker no Android).
- Aviso de tarefa concluída/arquivada/removida fica parado (não dispara, não é apagado): "Desfazer" não perde os avisos.

## Limites conhecidos (não são bugs)
- Sem push de servidor: com o app fechado nada avisa. Dois aparelhos abertos e offline ao mesmo tempo podem avisar uma vez cada.
- Service worker é o `generateSW` do vite-plugin-pwa: clicar no aviso do sistema não abre uma tela específica (precisaria de `injectManifest` com handler `notificationclick`).
- A tela de repetição de tarefas não oferece "N vezes" nem dia do mês (a regra aceita; só a interface não expõe). O `EventEditor` continua com o próprio bloco de repetição (não foi refatorado para usar `components/RecurrenceFields.tsx`).

## Tarefa da próxima sessão (Fase 3)
Tabelas `habits`, `habit_entries`, `subjects`, `assessments` **já existem** no servidor e no Dexie (ver `server/migrations/001_init.sql`, seção C): sem migration, a menos que um campo falte (aí migration nova `002_*.sql`, nunca editar a 001).
1. **Hábitos:** tipos `simple` / `quantity` / `timed`, dias da semana em bitmask (dom=1 … sáb=64), meta e unidade. Um registro por hábito e dia: `habitEntryId(habitId, date)` já está em `ids.ts`. Tela de hábitos, marcar no dia, sequência (streak) e histórico simples.
2. **Hoje:** acrescentar hábitos do dia (marcar direto no painel).
3. **Estudos:** disciplinas (`subjects`: nome, professor, período, cor) e avaliações (`assessments`: prova/trabalho/outro, data, nota, nota máxima, peso, entregue em). Média por disciplina. Provas e entregas próximas aparecem no Hoje e na Agenda.
4. Testes no mesmo estilo (`createMemoryStorage` + relógio `at(min)`), mensagens em português, tudo em arquivo pronto para o GitHub + um novo `PROXIMO-PASSO.md`.

## Regras do projeto (manter)
- Tudo em português. Nada é apagado de verdade (exclusão lógica). Datas `AAAA-MM-DD`, instantes UTC ISO com milissegundos; fuso do app `America/Sao_Paulo`.
- Registro por chave natural usa UUID v5 (ver `src/lib/ids.ts`).
- Serviços (`*-service.ts`) recebem `{ store, context }` e são testados sem tela; a tela só chama o objeto ligado em `service.ts`.
- Não ampliar escopo sem pedir. Rodar `npm test`, `npm run typecheck` e `npm run build` antes de entregar.

## Ainda não feito (ideias, não prioridade)
- Categorias/cores de evento (tabela `categories` existe); visão de semana; arrastar evento para outro dia.
- Tela para ver e gerenciar todos os avisos de uma vez; "adiar aviso" (soneca).
