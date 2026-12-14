-- Фото товара (картинка из общей таблицы media).
alter table products add column if not exists image_id uuid references media(id) on delete set null;
