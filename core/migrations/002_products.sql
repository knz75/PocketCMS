-- Таблицы блока "Товары".

create table if not exists categories (
  id   serial primary key,
  name text not null
);

create table if not exists products (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  price       numeric(12, 2) not null check (price > 0),
  currency    text not null,
  description text,
  sku         text,
  weight_kg   numeric(10, 3),
  attributes  jsonb not null default '[]'::jsonb,
  category_id int references categories(id) on delete set null,
  status      text not null default 'published' check (status in ('draft', 'published', 'unpublished')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists products_status_idx on products (status);
