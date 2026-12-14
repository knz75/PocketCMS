-- v1.14: файлы (PDF, Excel, документы, архивы) - поле «файл» в записях, вложения писем, файлы из форм сайта.
-- Содержимое в базе: переживает хостинги, которые стирают диск, и попадает в копию вместе с данными.
create table if not exists files (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  mime        text not null,
  size        integer not null,
  data        bytea not null,
  -- откуда: admin (загрузил сотрудник), site (посетитель в форме), mail (вложение письма)
  source      text not null default 'admin',
  created_at  timestamptz not null default now()
);
create index if not exists files_source_created on files (source, created_at);
