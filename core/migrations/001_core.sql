-- Ядро: пользователи и сессии, настройки, реестр блоков, шина событий,
-- секреты, сессии мастеров. Обычный PostgreSQL 13+, без расширений.

create table if not exists users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  password_hash text not null,
  role          text not null default 'admin',
  created_at    timestamptz not null default now()
);

-- В id хранится sha256 токена; сам токен есть только в cookie браузера.
create table if not exists sessions (
  id         text primary key,
  user_id    uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists settings (
  key   text primary key,
  value jsonb not null
);

create table if not exists blocks (
  id       text primary key,
  title    text not null,
  manifest jsonb not null,
  status   text not null default 'inactive' check (status in ('inactive', 'active', 'error')),
  config   jsonb not null default '{}'::jsonb
);

create table if not exists events (
  id           bigserial primary key,
  type         text not null,
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists events_unprocessed_idx on events (id) where processed_at is null;

create table if not exists secrets (
  id              uuid primary key default gen_random_uuid(),
  block_id        text references blocks(id) on delete cascade,
  name            text not null,
  value_encrypted text not null,
  created_at      timestamptz not null default now(),
  unique (block_id, name)
);

create table if not exists master_sessions (
  id         uuid primary key default gen_random_uuid(),
  block_id   text not null,
  state      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
