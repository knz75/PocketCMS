-- Учёт обращений к ИИ: пользователь платит своему провайдеру сам
-- и должен видеть расход. Также основа для месячного лимита.

create table if not exists llm_usage (
  id            bigserial primary key,
  created_at    timestamptz not null default now(),
  block_id      text,
  operation     text not null,
  driver        text not null,
  model         text not null,
  input_tokens  int not null default 0,
  output_tokens int not null default 0,
  ok            boolean not null
);
create index if not exists llm_usage_created_idx on llm_usage (created_at);
