-- Когда запись попала в текущий статус: для напоминаний «долго в статусе».
alter table block_records add column if not exists stage_at timestamptz;
update block_records set stage_at = updated_at where stage_at is null;
alter table block_records alter column stage_at set default now();

-- Напоминания: поле с датой и сдвиг в днях (или сколько дней в статусе).
alter table rules add column if not exists field text;
alter table rules add column if not exists days int;

-- Сообщения напоминаний привязаны не к событию шины, а к ключу «запись + дата».
alter table notifications alter column event_id drop not null;
alter table notifications add column if not exists key text;
create unique index if not exists notifications_rule_key on notifications (rule_id, key) where key is not null;
