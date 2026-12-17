-- Переводы текстов сайта на дополнительные языки (v1.16).
-- kind: page | record | block | site; ref - id страницы, записи, блока или 'site'.
-- data: { "путь.к.тексту": { "t": перевод, "src": оригинал, с которого переводили } } -
-- по src видно, что оригинал с тех пор поменялся и перевод устарел.
create table if not exists translations (
  kind text not null,
  ref text not null,
  lang text not null,
  data jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (kind, ref, lang)
);
