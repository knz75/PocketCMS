-- Декларативные блоки: загружаются из админки как описание (block.json), без кода.
-- kind = 'code' - блок из папки /blocks (встроенный), 'declarative' - загруженный.
alter table blocks add column if not exists kind text not null default 'code';
alter table blocks add column if not exists spec jsonb;

-- Записи всех декларативных блоков. Блок видит только свои (block_id) - доступ
-- только через ядро. Удаление блока удаляет и его записи.
create table if not exists block_records (
  id         uuid primary key default gen_random_uuid(),
  block_id   text not null references blocks(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  slug       text not null,
  status     text not null default 'published' check (status in ('draft', 'published')),
  sort       int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (block_id, slug)
);
create index if not exists block_records_block_idx on block_records (block_id, status);
