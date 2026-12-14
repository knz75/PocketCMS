-- Загруженные картинки (логотип темы, фото страниц и товаров). Файлы лежат в data/uploads.
create table if not exists media (
  id uuid primary key default gen_random_uuid(),
  file text not null unique,
  mime text not null,
  size int not null,
  original_name text,
  created_at timestamptz not null default now()
);
