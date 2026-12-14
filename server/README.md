# NEXO · servidor

Ponte de sincronização entre os seus aparelhos + entrega do app (PWA). Um único usuário, um único arquivo SQLite.

## Rodar

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm run create-user         # cria o seu usuário (uma vez)
npm start                   # http://127.0.0.1:3000
npm test                    # testes do sync, da API, de backup e de migrations
```

`npm run create-user -- --reset-password` troca a senha e desconecta todos os aparelhos.
O servidor escuta só em `127.0.0.1`; o acesso do celular será pelo Tailscale (passo a passo na Parte 5).
Backup automático: `data/backups/nexo-AAAA-MM-DD.db`, um por dia, os 7 mais recentes.

## API

JSON em tudo. Erro: `{ "error": "codigo", "message": "texto para mostrar" }`. Rotas protegidas: `Authorization: Bearer <token>`.

| Rota | Corpo → resposta |
|---|---|
| `GET /api/health` | `{ ok, time }` |
| `POST /api/auth/login` | `{ email, password, device_id, device_name }` → `{ token, expires_at, user, server_time }` |
| `GET /api/auth/me` · `POST /api/auth/logout` | `{ user, device_id, server_time }` · `{ ok }` |
| `POST /api/sync/push` | `{ ops: [{ op_id, table, base_updated_at, record }] }` (até 500) → `{ results: [{ op_id, status, error?, conflict_copy_id? }], last_seq, server_time }` |
| `GET /api/sync/pull?since=0&limit=500` | → `{ changes: [{ table, seq, record }], next_cursor, has_more, last_seq, server_time }` |
| `GET /api/backup/export` | → arquivo JSON `{ app: "nexo", format_version: 1, exported_at, tables }` |
| `POST /api/backup/import` | o mesmo JSON → `{ applied, stale, rejected, errors }` (mescla; nunca apaga) |

## Regras do sync (o que o app precisa seguir)

- Cada operação leva o **registro inteiro** (todas as colunas, menos `server_seq`; `user_id` é opcional e sempre sobrescrito). Colunas nulas vão como `null`; booleanos como `0`/`1`.
- `status` do push: `applied`, `stale` (já havia versão mais nova) e `duplicate` (reenvio) **confirmam**: pode sair da fila. `rejected` **não foi gravada**: manter na fila, marcar como erro e mostrar o `error`.
- Vale a edição com maior `updated_at`; empate vai para o maior `device_id`. `updated_at` mais de 10 min no futuro é recusado (relógio do aparelho errado).
- `base_updated_at` = o `updated_at` da versão do servidor sobre a qual a edição foi feita (`null` para registro criado no aparelho). Só serve para detectar edição simultânea de **notas**: a versão que perde vira cópia (`conflict_of` aponta para a original).
- Pull: guarde o `next_cursor` e mande como `since`; repita enquanto `has_more`. Se `last_seq` vier **menor** que o seu cursor, o servidor foi restaurado de um backup: zere o cursor e reenvie tudo.
- Registros por chave natural (`task_tags`, `habit_entries`, `event_exceptions`, `goal_links`, `note_links`) usam id **UUID v5** de `NEXO_NAMESPACE` (em `server/src/lib/uuid.ts`) + a chave. O app precisa usar o mesmo namespace.
- Os registros e as respostas guardam `date` como `AAAA-MM-DD` e instantes como `AAAA-MM-DDTHH:MM:SS.sssZ` (UTC).
