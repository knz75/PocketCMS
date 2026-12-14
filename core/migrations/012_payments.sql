-- Платежи: ссылка на оплату (/pay/<token>) для записи блока или отдельная.
-- Сумма в минимальных единицах (гроши, центы). Ключи платёжных систем - в secrets.
create table if not exists payments (
  id             uuid primary key default gen_random_uuid(),
  token          text not null unique,
  title          text not null,
  amount         integer not null check (amount > 0),
  currency       text not null,
  -- pending - ждёт оплаты; claimed - клиент сообщил о переводе; paid; cancelled
  status         text not null default 'pending',
  -- paypal | transfer | stripe | manual
  method         text,
  block_id       text references blocks(id) on delete set null,
  record_id      uuid references block_records(id) on delete set null,
  payer          text,
  provider_ref   text,
  stripe_session text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  paid_at        timestamptz
);
create index if not exists payments_record_idx on payments (record_id);
create index if not exists payments_created_idx on payments (created_at desc);
-- Одна транзакция PayPal/Stripe не может оплатить два платежа
create unique index if not exists payments_provider_ref on payments (method, provider_ref) where provider_ref is not null;
