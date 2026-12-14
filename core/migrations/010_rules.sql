-- Правила «когда в блоке случилось событие - сообщить»: новая заявка, смена статуса.
create table if not exists rules (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  enabled    boolean not null default true,
  block_id   text not null references blocks(id) on delete cascade,
  -- created | created_site | status_changed | updated
  event      text not null,
  -- status_changed: в какой статус (null - в любой)
  stage      text,
  -- telegram | email
  channel    text not null,
  -- id чата Telegram или адреса e-mail через запятую
  target     text not null,
  -- шаблон сообщения; null - составить из полей записи
  template   text,
  created_at timestamptz not null default now()
);
create index if not exists rules_block_idx on rules (block_id);

-- Очередь сообщений: правило ставит сообщение, отправка идёт отдельно и повторяется при сбое.
-- Одно событие по одному правилу - одно сообщение (unique).
create table if not exists notifications (
  id         bigserial primary key,
  rule_id    uuid not null references rules(id) on delete cascade,
  event_id   bigint not null,
  channel    text not null,
  target     text not null,
  subject    text not null,
  body       text not null,
  -- pending | sending | sent | failed | skipped
  status     text not null default 'pending',
  attempts   int not null default 0,
  next_at    timestamptz not null default now(),
  error      text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  unique (rule_id, event_id)
);
create index if not exists notifications_pending_idx on notifications (next_at) where status in ('pending', 'sending');

-- До какого события правила уже просмотрены. Старые события правилам не достаются.
create table if not exists rules_cursor (
  id         int primary key default 1 check (id = 1),
  last_event bigint not null
);
insert into rules_cursor (id, last_event) select 1, coalesce(max(id), 0) from events on conflict (id) do nothing;
