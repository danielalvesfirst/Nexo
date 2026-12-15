# NEXO

Organização pessoal para uso próprio: funciona **sem internet** no notebook e no celular e sincroniza entre eles por um servidor seu, que roda no notebook. Um único usuário. Os dados são seus: exporte e importe tudo em JSON.

**Estado:**
- **Fase 1 (base), pronta:** login, banco local, sincronização, caixa de entrada com captura rápida, tema, PWA, exportar/importar.
- **Fase 2, parte 1, pronta:** tarefas (lista, por prazo, por prioridade e Kanban), busca e filtros combináveis e salvos, subtarefas, etiquetas, projetos e subprojetos com progresso, e a caixa de entrada virando tarefa.
- **Fase 2, parte 2, pronta:** agenda com visão de mês e lista do dia, eventos com hora ou de dia inteiro, eventos de vários dias, repetição (diária, semanal com dias escolhidos, mensal, anual, com intervalo e data final), e mudar, mover ou cancelar só uma data de um evento que se repete (ou "esta e as próximas").
- **Fase 2, parte 3, pronta:** painel **Hoje** (eventos do dia, tarefas atrasadas e de hoje, caixa de entrada), **avisos** de tarefas e de eventos (na hora ou com antecedência, vários por item) e **tarefas que se repetem** (ao concluir, nasce a próxima).
- **Próximas:** hábitos e estudos (3), extras (4).

## Requisitos

- Node 22 ou mais novo
- Tailscale (só para usar no celular), instalado por você no notebook e no celular, na mesma conta

## Primeira vez

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env   (os padrões já funcionam)
npm run create-user         # cria o seu usuário: e-mail e senha (mínimo 10 caracteres)
npm run build               # gera o app em dist/
npm start                   # http://127.0.0.1:3000
```

Abra `http://127.0.0.1:3000` no notebook e entre. Para trocar a senha: `npm run create-user -- --reset-password`.

Desenvolvendo (dois terminais): `npm run server:dev` e `npm run dev` (o app em http://127.0.0.1:5173, com `/api` apontando para o servidor).

## Usar no celular (Tailscale)

1. No painel do Tailscale (login.tailscale.com), em **DNS**, deixe o MagicDNS ligado e ative **HTTPS Certificates**.
2. No notebook, com o NEXO rodando (`npm start`): `tailscale serve --bg 3000`. Depois `tailscale serve status` mostra o endereço, algo como `https://seu-notebook.sua-rede.ts.net`. Só os seus aparelhos na rede Tailscale enxergam esse endereço. Para desligar: `tailscale serve reset`. Se o comando for diferente na sua versão, veja `tailscale serve --help`.
3. No celular, com o Tailscale ligado, abra esse endereço, entre com o seu e-mail e senha e instale o app:
   - **iPhone** (Safari): Compartilhar, depois **Adicionar à Tela de Início**.
   - **Android** (Chrome): menu ⋮, depois **Instalar app**.

O Tailscale só precisa estar ligado **para sincronizar**. Depois de instalado, o app abre e funciona sem internet, e sincroniza sozinho quando o servidor voltar.

## Como a sincronização se comporta

- Tudo é gravado primeiro no aparelho e entra numa fila. A fila é enviada ao abrir o app, ao voltar a conexão, ao voltar para a aba e a cada 3 minutos. Em falha, tenta de novo com espera crescente.
- O indicador (canto do menu, ou em **Configurações**) mostra: **Sincronizado**, **Sincronizando**, **Offline** (com quantas alterações estão guardadas), **pendentes**, **erro** (o servidor recusou uma alteração; ela fica visível em Configurações, com o motivo, e pode ser tentada de novo) e **Entre de novo** (a sessão expirou; seus dados continuam salvos).
- Duas edições do mesmo registro: vale a mais recente. Em **notas**, a versão que perde vira uma cópia (nada se perde).
- O servidor pode ficar desligado por dias. Quando voltar, os aparelhos se acertam sozinhos.
- Se o servidor voltar de um backup antigo, os aparelhos percebem e reenviam o que ele perdeu.
- Relógio errado: um aparelho com a hora mais de 10 minutos adiantada tem as alterações recusadas (para não vencer todos os conflitos). Corrija a hora do aparelho.

## Avisos e tarefas que se repetem

- **Avisos**: em uma tarefa ou em um evento, em **Avisos**, escolha a antecedência (na hora, 5 min, 15 min, 1 h, 1 dia...) e toque em **Adicionar aviso**. Pode haver vários por item. Tarefa precisa de prazo ou horário planejado; sem horário, ela avisa às **9h** do dia do prazo (evento de dia inteiro também). Evento que se repete avisa em cada data (datas canceladas ou movidas são respeitadas).
- **Quando o aviso aparece**: dentro do NEXO, enquanto ele estiver aberto (verificação a cada 30 segundos e ao voltar para o app). Em **Configurações, Avisos**, ative a permissão para também receber o aviso do sistema com o app em segundo plano. **Não há push de servidor**: com o app fechado, nada avisa; ao abrir, aparecem os avisos de até 6 horas atrás, e os mais velhos são descartados em silêncio.
- **Entre aparelhos**: o aviso já mostrado é marcado e sincroniza, então o outro aparelho não repete. Se os dois estiverem abertos e offline ao mesmo tempo, os dois podem avisar uma vez.
- **Tarefa que se repete**: no editor da tarefa, em **Repetição** (exige prazo). Ao concluir, nasce a próxima, com mesmo título, prioridade, projeto, etiquetas, subtarefas desmarcadas e avisos, e prazo na próxima data da regra **depois do prazo e depois de hoje** (concluir com atraso não cria uma tarefa já atrasada). Com "N vezes", cada conclusão gasta uma. Reabrir (ou **Desfazer**) uma tarefa concluída remove a próxima, se ninguém mexeu nela. Concluir a mesma tarefa em dois aparelhos não duplica a próxima.

## Seus dados e backups

- **Configurações, Seus dados, Exportar tudo** baixa um JSON com tudo que há no aparelho (inclusive o que foi removido e o que ainda não sincronizou). **Importar backup** mescla: entra o que é novo ou mais recente, e nada é apagado.
- O servidor guarda um backup por dia em `data/backups/` (os 7 mais recentes). Para restaurar: pare o servidor, copie o arquivo escolhido para `data/nexo.db`, apague `data/nexo.db-wal` e `data/nexo.db-shm` se existirem e inicie de novo.
- Sair do app **não apaga** os dados do aparelho.
- No celular, instalar o app na tela inicial reduz o risco de o navegador apagar os dados por falta de espaço. Em **Configurações, Este aparelho** o app mostra se a proteção está ativa.

## Iniciar junto com o sistema (opcional)

- **Linux (systemd)**: crie `/etc/systemd/system/nexo.service`:

  ```ini
  [Unit]
  Description=NEXO
  After=network-online.target

  [Service]
  WorkingDirectory=/caminho/para/nexo
  ExecStart=/usr/bin/npm start
  Restart=on-failure
  User=SEU_USUARIO

  [Install]
  WantedBy=multi-user.target
  ```

  e rode `sudo systemctl enable --now nexo`. Se instalou o Node com nvm, troque `/usr/bin/npm` pelo caminho completo do seu `npm`.
- **Windows**: Agendador de Tarefas, **Criar Tarefa Básica**, gatilho **Ao fazer logon**, ação **Iniciar um programa**: programa `npm.cmd`, argumentos `start`, **Iniciar em** a pasta do projeto.
- **macOS ou qualquer sistema (pm2)**: `npm i -g pm2`, `pm2 start npm --name nexo -- start`, `pm2 save` e `pm2 startup` (rode o comando que ele mostrar).

O mesmo código roda sem mudanças em um Raspberry Pi ou VPS, se um dia você quiser o servidor sempre ligado.

## Testes

`npm test` roda os testes do sincronismo (dois aparelhos simulados contra o servidor real, conflitos, reenvio, servidor restaurado), da API, do banco local (Dexie) e do backup. `npm run typecheck` confere os tipos.

## Conferir que as Fases 1 e 2 estão funcionando

1. `npm test` passa sem falhas.
2. No notebook: entre, anote 2 itens e veja o indicador chegar em **Sincronizado**.
3. No celular (Tailscale ligado): abra o endereço, entre e veja os 2 itens.
4. No celular, desligue a rede e anote um item: o indicador mostra **Offline, 1 alteração guardada**. Religue: ele vira **Sincronizado** e o item aparece no notebook.
5. No notebook, pare o servidor (Ctrl+C), anote um item (o app segue funcionando), inicie o servidor de novo e veja sincronizar.
6. Em **Configurações**, exporte e importe o mesmo arquivo: nada duplica ("já estavam aqui").
7. Com o app instalado no celular e sem internet, abra-o: ele abre normalmente.
8. Em **Tarefas**, crie uma tarefa, abra-a e dê prazo, prioridade, projeto, etiqueta e subtarefas. Troque entre Lista, Prazo, Prioridade e Kanban. No Kanban, arraste um cartão para outra coluna (no celular, use o seletor do cartão).
9. Em **Tarefas**, filtre por algo (por exemplo, prioridade alta), toque em **Salvar este filtro** e aplique-o depois. Em **Projetos**, crie um projeto, um subprojeto e veja o progresso mudar ao concluir tarefas.
10. Na **Caixa de entrada**, use **Virar tarefa** em um item: o editor abre para você completar.
11. Sincronize: o que você fez no notebook aparece no celular, e o contrário, inclusive depois de ficar offline.

12. Em **Agenda**, toque em **Novo evento**: crie um com hora e outro de dia inteiro. Crie um "Toda semana" com dois dias marcados e veja os pontos no calendário.
13. Abra uma data desse evento que se repete, escolha **Só esta data**, mude a hora e salve: só ela muda. Depois exclua **Só esta** de outra data: ela some e as demais ficam.
14. Abra o evento, escolha **Esta e as próximas** em Excluir: a série termina no dia anterior.
15. No celular, crie um evento, sincronize e confira que ele aparece no notebook (e o contrário), inclusive uma data cancelada.

16. Em **Tarefas**, crie uma tarefa com prazo de hoje, abra-a e em **Repetição** escolha **Toda semana**. Conclua: aparece "A próxima vence em..." e a nova tarefa está na lista com o ícone de repetição. Toque em **Desfazer**: a nova some.
17. Abra uma tarefa, dê um prazo e adicione um aviso **Na hora** (ou crie um evento para daqui a 2 minutos com aviso **Na hora**): quando a hora chegar, o aviso aparece na tela. Em **Configurações, Avisos**, ative a permissão e confira o aviso do sistema com o app em outra aba.
18. Em **Hoje**, confira: o evento do dia aparece em **Agenda de hoje**, a tarefa vencida em **Atrasadas** e a de hoje em **Tarefas de hoje**. Toque no círculo de uma tarefa: ela sai da lista.
19. No celular, depois de sincronizar, confira que o aviso criado no notebook aparece lá e que o aviso já mostrado em um aparelho não se repete no outro.

## Onde fica cada coisa

`src/` é o app (React): `modules/<módulo>/` (`agenda/` tem a recorrência em `recurrence.ts`, a expansão em `domain.ts` e as regras de gravação em `event-service.ts`; `tasks/task-recurrence.ts` calcula a próxima tarefa; `reminders/` tem o cálculo dos disparos em `domain.ts` e as regras em `reminder-service.ts`; `today/` monta o painel Hoje) (regras em `service`, acesso a dados em `repository`), `services/sync/` (fila, motor e Dexie), `components/`, `pages/`. `server/` é o servidor (Node + SQLite): `migrations/` em SQL, `src/sync/` (regras de gravação e pull), `test/`. O contrato da API está em `server/README.md`.
