-- =====================================================================
-- NEXO (versão pessoal) · migration 001 · esquema inicial do servidor
-- SQLite, tabelas STRICT. Aplicada pelo runner de migrations (Parte 2).
-- =====================================================================
-- Ao abrir cada conexão (no código, não aqui):
--   PRAGMA journal_mode = WAL;   PRAGMA foreign_keys = ON;
--   PRAGMA busy_timeout = 5000;  PRAGMA synchronous = NORMAL;
--
-- CONVENÇÕES (valem para todas as tabelas de dados)
--  1. IDs são TEXT. UUID v7 gerado no cliente, para criar offline sem colisão.
--     Exceção: registros definidos por chave natural (task_tags, habit_entries,
--     event_exceptions, goal_links, note_links) usam UUID v5 derivado dessa
--     chave. Dois aparelhos que criarem "o mesmo" registro offline convergem
--     para a mesma linha, em vez de duplicar.
--  2. Data com hora: TEXT ISO 8601 em UTC com milissegundos
--     (YYYY-MM-DDTHH:MM:SS.sssZ, o que Date.toISOString() produz). O formato é
--     fixo, então comparar como texto equivale a comparar no tempo.
--  3. Data sem hora (prazo, registro de hábito, dia inteiro): TEXT YYYY-MM-DD,
--     nunca convertida por fuso.
--  4. Booleanos: INTEGER 0/1 (o IndexedDB não indexa boolean).
--  5. Exclusão lógica: deleted_at preenchido. Sem DELETE físico e sem
--     ON DELETE CASCADE nas tabelas de dados.
--  6. Colunas de sincronização em toda tabela de dados: id, user_id,
--     created_at, updated_at, deleted_at, device_id (última edição) e server_seq.
--  7. server_seq é atribuído pelo SERVIDOR a cada gravação, a partir de um
--     contador por usuário (sync_state). O pull usa "server_seq > cursor" e
--     não "updated_at > último sync": updated_at vem do relógio do aparelho, e
--     uma edição feita offline às 10h que chegasse ao servidor às 12h ficaria
--     "no passado" para quem já sincronizou às 11h e nunca seria baixada.
--  8. Sem FOREIGN KEY entre tabelas de dados (só para users). O sync pode
--     entregar registros fora de ordem, e uma FK pendente travaria a fila.
--     A integridade fica no serviço e no Zod; relações são colunas TEXT
--     indexadas.
--  9. Sem UNIQUE além da PK nas tabelas de dados (ex.: nome de tag): duas
--     criações offline do mesmo valor travariam o push. Duplicatas são
--     tratadas no serviço.
-- 10. CHECK só para conjuntos fechados da especificação (alterar um CHECK no
--     SQLite exige recriar a tabela). O restante é validado pelo Zod.
-- 11. Conflito: vale o maior updated_at; em empate, o maior device_id
--     (determinístico). Cada operação do push carrega o registro inteiro.
--     Em notas, a versão perdida vira uma cópia (notes.conflict_of).
-- 12. Índices: (user_id, server_seq) em toda tabela de dados serve ao pull. Os
--     demais atendem às consultas frequentes e são parciais
--     (WHERE deleted_at IS NULL). Os índices das telas são espelhados no
--     Dexie, que é onde essas consultas realmente rodam.


-- ---------------------------------------------------------------------
-- A) INFRAESTRUTURA DO SERVIDOR (não sincronizada)
-- ---------------------------------------------------------------------

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,                       -- argon2id; nunca a senha
  created_at    TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX uq_users_email  ON users (email);
CREATE UNIQUE INDEX uq_users_single ON users ((1));  -- um único usuário, garantido pelo banco

CREATE TABLE devices (
  id           TEXT PRIMARY KEY,                     -- device_id gerado e guardado no aparelho
  user_id      TEXT NOT NULL REFERENCES users (id),
  name         TEXT NOT NULL,                        -- ex.: 'Notebook', 'Celular'
  created_at   TEXT NOT NULL,
  last_seen_at TEXT
) STRICT;

CREATE TABLE sessions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users (id),
  device_id    TEXT NOT NULL REFERENCES devices (id),
  token_hash   TEXT NOT NULL,                        -- SHA-256 do token; o token em si nunca é gravado
  created_at   TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  revoked_at   TEXT
) STRICT;
CREATE UNIQUE INDEX uq_sessions_token ON sessions (token_hash);
CREATE INDEX idx_sessions_user        ON sessions (user_id);

CREATE TABLE sync_state (
  user_id  TEXT PRIMARY KEY REFERENCES users (id),
  last_seq INTEGER NOT NULL DEFAULT 0                -- último server_seq atribuído
) STRICT;

-- Idempotência do push: reenvio após falha de rede não reaplica a operação
-- (evita, por exemplo, criar duas cópias de conflito).
CREATE TABLE applied_ops (
  op_id      TEXT PRIMARY KEY,                       -- gerado no cliente
  user_id    TEXT NOT NULL REFERENCES users (id),
  device_id  TEXT NOT NULL,
  applied_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_applied_ops_at ON applied_ops (applied_at);  -- limpeza periódica


-- ---------------------------------------------------------------------
-- B) FASES 1 e 2 · projetos, tarefas e agenda
-- ---------------------------------------------------------------------

CREATE TABLE projects (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  name       TEXT NOT NULL,
  color      TEXT,
  icon       TEXT,
  parent_id  TEXT,                                   -- subprojetos (progresso é calculado, não gravado)
  start_date TEXT,
  end_date   TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_projects_seq    ON projects (user_id, server_seq);
CREATE INDEX idx_projects_parent ON projects (parent_id)
  WHERE deleted_at IS NULL AND parent_id IS NOT NULL;

CREATE TABLE tasks (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users (id),
  title             TEXT NOT NULL,
  description       TEXT,
  status            TEXT NOT NULL DEFAULT 'inbox'
                    CHECK (status IN ('inbox', 'todo', 'in_progress', 'done', 'archived')),
  priority          INTEGER NOT NULL DEFAULT 0
                    CHECK (priority BETWEEN 0 AND 4),  -- 0 nenhuma · 1 baixa · 2 média · 3 alta · 4 urgente
  due_date          TEXT,                            -- prazo (date)
  planned_start     TEXT,                            -- horário planejado (UTC); aparece na agenda
  estimated_minutes INTEGER CHECK (estimated_minutes IS NULL OR estimated_minutes > 0),
  project_id        TEXT,
  position          REAL NOT NULL DEFAULT 0,         -- ordem em lista/Kanban: média entre os vizinhos
  recurrence_rule   TEXT,                            -- RRULE (RFC 5545)
  completed_at      TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_tasks_seq     ON tasks (user_id, server_seq);
CREATE INDEX idx_tasks_status  ON tasks (status, position) WHERE deleted_at IS NULL;
CREATE INDEX idx_tasks_due     ON tasks (due_date)
  WHERE deleted_at IS NULL AND due_date IS NOT NULL;
CREATE INDEX idx_tasks_planned ON tasks (planned_start)
  WHERE deleted_at IS NULL AND planned_start IS NOT NULL;
CREATE INDEX idx_tasks_project ON tasks (project_id)
  WHERE deleted_at IS NULL AND project_id IS NOT NULL;

CREATE TABLE subtasks (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  task_id    TEXT NOT NULL,
  title      TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  position   REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_subtasks_seq  ON subtasks (user_id, server_seq);
CREATE INDEX idx_subtasks_task ON subtasks (task_id, position) WHERE deleted_at IS NULL;

CREATE TABLE tags (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  name       TEXT NOT NULL,
  color      TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_tags_seq ON tags (user_id, server_seq);

-- id = UUID v5 de (task_id + tag_id). Desmarcar a etiqueta = preencher deleted_at.
CREATE TABLE task_tags (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  task_id    TEXT NOT NULL,
  tag_id     TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_task_tags_seq  ON task_tags (user_id, server_seq);
CREATE INDEX idx_task_tags_task ON task_tags (task_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_task_tags_tag  ON task_tags (tag_id)  WHERE deleted_at IS NULL;

CREATE TABLE categories (                            -- categorias/cores dos eventos
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  name       TEXT NOT NULL,
  color      TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_categories_seq ON categories (user_id, server_seq);

-- Evento com hora usa starts_at/ends_at (UTC). Evento de dia inteiro usa
-- start_date/end_date (date, sem fuso; end_date é o último dia, inclusive).
CREATE TABLE events (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users (id),
  title           TEXT NOT NULL,
  description     TEXT,
  location        TEXT,
  url             TEXT,
  category_id     TEXT,
  all_day         INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
  starts_at       TEXT,
  ends_at         TEXT,
  start_date      TEXT,
  end_date        TEXT,
  recurrence_rule TEXT,                              -- RRULE (RFC 5545)
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL,
  CHECK (
    (all_day = 0 AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at >= starts_at
                 AND start_date IS NULL AND end_date IS NULL)
    OR
    (all_day = 1 AND start_date IS NOT NULL AND end_date IS NOT NULL AND end_date >= start_date
                 AND starts_at IS NULL AND ends_at IS NULL)
  )
) STRICT;
CREATE INDEX idx_events_seq        ON events (user_id, server_seq);
CREATE INDEX idx_events_starts_at  ON events (starts_at)
  WHERE deleted_at IS NULL AND starts_at IS NOT NULL;
CREATE INDEX idx_events_start_date ON events (start_date)
  WHERE deleted_at IS NULL AND start_date IS NOT NULL;

-- Exceção de UMA ocorrência de evento recorrente. id = UUID v5 de
-- (event_id + original_start). Campos NULL herdam do evento.
CREATE TABLE event_exceptions (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users (id),
  event_id       TEXT NOT NULL,
  original_start TEXT NOT NULL,                      -- início original: UTC (com hora) ou date (dia inteiro)
  cancelled      INTEGER NOT NULL DEFAULT 0 CHECK (cancelled IN (0, 1)),
  title          TEXT,
  description    TEXT,
  location       TEXT,
  starts_at      TEXT,
  ends_at        TEXT,
  start_date     TEXT,
  end_date       TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_event_exceptions_seq   ON event_exceptions (user_id, server_seq);
CREATE INDEX idx_event_exceptions_event ON event_exceptions (event_id) WHERE deleted_at IS NULL;

CREATE TABLE reminders (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users (id),
  target_type    TEXT NOT NULL,                      -- 'task' | 'event' (validado no Zod)
  target_id      TEXT NOT NULL,
  offset_minutes INTEGER NOT NULL DEFAULT 0 CHECK (offset_minutes >= 0),  -- antecedência
  remind_at      TEXT NOT NULL,                      -- instante do disparo (UTC), recalculado pelo serviço
  notified_at    TEXT,                               -- já avisado (evita repetir entre aparelhos)
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_reminders_seq     ON reminders (user_id, server_seq);
CREATE INDEX idx_reminders_target  ON reminders (target_type, target_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_reminders_pending ON reminders (remind_at)
  WHERE deleted_at IS NULL AND notified_at IS NULL;


-- ---------------------------------------------------------------------
-- C) FASE 3 · hábitos e estudos (campos podem ser refinados por migrations)
-- ---------------------------------------------------------------------

CREATE TABLE habits (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users (id),
  name         TEXT NOT NULL,
  type         TEXT NOT NULL DEFAULT 'simple'
               CHECK (type IN ('simple', 'quantity', 'timed')),
  target_value REAL CHECK (target_value IS NULL OR target_value > 0),  -- quantitativo: meta; temporizado: minutos
  unit         TEXT,                                 -- ex.: 'copos', 'páginas'
  weekdays     INTEGER NOT NULL DEFAULT 127
               CHECK (weekdays BETWEEN 1 AND 127),   -- bitmask: dom=1 seg=2 ter=4 qua=8 qui=16 sex=32 sáb=64
  color        TEXT,
  icon         TEXT,
  start_date   TEXT,
  archived_at  TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_habits_seq ON habits (user_id, server_seq);

-- Um registro por hábito e por dia. id = UUID v5 de (habit_id + entry_date).
CREATE TABLE habit_entries (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  habit_id   TEXT NOT NULL,
  entry_date TEXT NOT NULL,                          -- date
  value      REAL NOT NULL DEFAULT 1 CHECK (value >= 0),  -- simples: 1; quantitativo: quantidade; temporizado: minutos
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_habit_entries_seq   ON habit_entries (user_id, server_seq);
CREATE INDEX idx_habit_entries_habit ON habit_entries (habit_id, entry_date) WHERE deleted_at IS NULL;
CREATE INDEX idx_habit_entries_date  ON habit_entries (entry_date) WHERE deleted_at IS NULL;

CREATE TABLE subjects (                              -- disciplinas
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  name       TEXT NOT NULL,
  professor  TEXT,
  period     TEXT,                                   -- semestre, ex.: '2026.2'
  color      TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_subjects_seq    ON subjects (user_id, server_seq);
CREATE INDEX idx_subjects_period ON subjects (period) WHERE deleted_at IS NULL;

CREATE TABLE assessments (                           -- provas, trabalhos e entregas
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users (id),
  subject_id   TEXT NOT NULL,
  title        TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'exam',         -- 'exam' | 'assignment' | 'other' (validado no Zod)
  due_date     TEXT,                                 -- date da prova ou prazo de entrega
  grade        REAL CHECK (grade IS NULL OR grade >= 0),
  max_grade    REAL NOT NULL DEFAULT 10 CHECK (max_grade > 0),
  weight       REAL CHECK (weight IS NULL OR weight > 0),
  delivered_at TEXT,                                 -- trabalhos/entregas: quando foi entregue
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_assessments_seq     ON assessments (user_id, server_seq);
CREATE INDEX idx_assessments_subject ON assessments (subject_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_assessments_due     ON assessments (due_date)
  WHERE deleted_at IS NULL AND due_date IS NOT NULL;


-- ---------------------------------------------------------------------
-- D) FASE 4 · extras (rascunho; só existem aqui para o sync e o backup
--    serem genéricos desde o início)
-- ---------------------------------------------------------------------

CREATE TABLE goals (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  title       TEXT NOT NULL,
  description TEXT,
  target_date TEXT,
  status      TEXT NOT NULL DEFAULT 'active',        -- 'active' | 'achieved' | 'archived' (validado no Zod)
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_goals_seq ON goals (user_id, server_seq);

-- Itens que alimentam o progresso do objetivo. id = UUID v5 de (goal_id + target_type + target_id).
CREATE TABLE goal_links (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  goal_id     TEXT NOT NULL,
  target_type TEXT NOT NULL,                         -- 'task' | 'project' | 'habit' (validado no Zod)
  target_id   TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_goal_links_seq  ON goal_links (user_id, server_seq);
CREATE INDEX idx_goal_links_goal ON goal_links (goal_id) WHERE deleted_at IS NULL;

CREATE TABLE notes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  title       TEXT NOT NULL DEFAULT '',
  body        TEXT NOT NULL DEFAULT '',              -- Markdown
  conflict_of TEXT,                                  -- se for cópia de conflito: id da nota original
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_notes_seq      ON notes (user_id, server_seq);
CREATE INDEX idx_notes_conflict ON notes (conflict_of)
  WHERE deleted_at IS NULL AND conflict_of IS NOT NULL;

-- id = UUID v5 de (note_id + target_type + target_id).
CREATE TABLE note_links (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  note_id     TEXT NOT NULL,
  target_type TEXT NOT NULL,                         -- 'task' | 'project' | 'event' | 'subject' (validado no Zod)
  target_id   TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_note_links_seq    ON note_links (user_id, server_seq);
CREATE INDEX idx_note_links_note   ON note_links (note_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_note_links_target ON note_links (target_type, target_id) WHERE deleted_at IS NULL;

CREATE TABLE saved_filters (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  name       TEXT NOT NULL,
  entity     TEXT NOT NULL DEFAULT 'tasks',
  definition TEXT NOT NULL CHECK (json_valid(definition)),  -- filtros combináveis, em JSON
  position   REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_saved_filters_seq ON saved_filters (user_id, server_seq);

CREATE TABLE focus_sessions (                        -- Pomodoro
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users (id),
  task_id         TEXT,
  kind            TEXT NOT NULL DEFAULT 'focus',     -- 'focus' | 'break' (validado no Zod)
  planned_seconds INTEGER NOT NULL CHECK (planned_seconds > 0),
  started_at      TEXT NOT NULL,
  ended_at        TEXT,
  completed       INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_focus_sessions_seq     ON focus_sessions (user_id, server_seq);
CREATE INDEX idx_focus_sessions_task    ON focus_sessions (task_id)
  WHERE deleted_at IS NULL AND task_id IS NOT NULL;
CREATE INDEX idx_focus_sessions_started ON focus_sessions (started_at) WHERE deleted_at IS NULL;

CREATE TABLE activity_log (                          -- histórico e estatísticas
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  action      TEXT NOT NULL,                         -- ex.: 'create', 'update', 'complete'
  occurred_at TEXT NOT NULL,
  details     TEXT CHECK (details IS NULL OR json_valid(details)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  device_id  TEXT NOT NULL, server_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_activity_log_seq    ON activity_log (user_id, server_seq);
CREATE INDEX idx_activity_log_entity ON activity_log (entity_type, entity_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_activity_log_time   ON activity_log (occurred_at) WHERE deleted_at IS NULL;
