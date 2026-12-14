-- v1.13: картинки хранятся и в базе. На бесплатных хостингах (Render и др.) диск стирается при каждом
-- перезапуске; база - нет. Файлы на диске остаются быстрым кэшем: нет файла - берётся из базы.
create table if not exists media_data (
  file text primary key,
  data bytea not null
);
