-- v1.15: планировщик ядра и версии с откатом.

-- Задания «когда - что сделать»: опубликовать запись в срок, снять с сайта, любое действие.
-- key - чтобы одно и то же задание не ставилось дважды (новая дата заменяет старую).
create table if not exists jobs (
  id         bigserial primary key,
  kind       text not null,
  run_at     timestamptz not null,
  params     jsonb not null default '{}'::jsonb,
  key        text,
  -- pending | running | done | failed | cancelled
  status     text not null default 'pending',
  attempts   int not null default 0,
  error      text,
  result     text,
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create unique index if not exists jobs_key on jobs (key) where key is not null and status = 'pending';
create index if not exists jobs_due on jobs (run_at) where status = 'pending';

-- Когда последний раз выполнялась периодическая работа (проверка почты, автокопия...): переживает перезапуск.
create table if not exists task_runs (
  name     text primary key,
  last_run timestamptz not null
);

-- Прежние версии: запись, страница, оформление, описание блока. Хранятся последние 20 каждого.
create table if not exists revisions (
  id         bigserial primary key,
  kind       text not null,
  ref        text not null,
  data       jsonb not null,
  by_whom    text,
  created_at timestamptz not null default now()
);
create index if not exists revisions_ref on revisions (kind, ref, id desc);
