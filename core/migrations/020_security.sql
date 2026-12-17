-- v1.15.1: доступ к файлам по блокам и счётчики попыток в базе.

-- Кто из сотрудников загрузил файл: свежий файл (ещё не в записи) видит только он и владелец.
alter table files add column if not exists uploaded_by uuid;

-- Попытки (вход, отправка форм, загрузки): в базе, а не в памяти процесса - не обнуляются
-- после перезапуска и общие для нескольких серверов. key - хеш (адреса и e-mail открыто не хранятся).
create table if not exists rate_hits (
  name text not null,
  key  text not null,
  at   timestamptz not null default now()
);
create index if not exists rate_hits_key on rate_hits (name, key, at);
