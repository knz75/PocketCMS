-- v1.14: правило не только сообщает владельцу, но и делает: письмо клиенту, смена статуса,
-- заполнение поля, шаг ИИ, отправка во внешний сервис (вебхук). Параметры действия - в params.
alter table rules add column if not exists action text not null default 'notify';
alter table rules add column if not exists params jsonb not null default '{}'::jsonb;

-- Подключения-источники: откуда приходят записи (входящая почта, входящий вебхук).
create table if not exists sources (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null,
  title       text not null,
  enabled     boolean not null default true,
  block_id    text not null references blocks(id) on delete cascade,
  -- что куда класть: { "title": "subject", "email": "from", ... } и настройки источника (без паролей)
  config      jsonb not null default '{}'::jsonb,
  -- секретная часть адреса входящего вебхука (хэш хранится, сам токен показывается один раз)
  token_hash  text,
  -- состояние источника: последнее прочитанное письмо и т.п.
  state       jsonb not null default '{}'::jsonb,
  last_run    timestamptz,
  last_error  text,
  received    integer not null default 0,
  created_at  timestamptz not null default now()
);
create unique index if not exists sources_token on sources (token_hash) where token_hash is not null;
