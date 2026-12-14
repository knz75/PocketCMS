-- Секции страниц: главная (и любая страница) собирается из кусков -
-- баннер, текст, записи блока, форма, кнопка. Хранятся списком в порядке показа.
alter table pages add column if not exists sections jsonb not null default '[]'::jsonb;

-- Роли: admin - владелец (всё), editor - работает с записями, viewer - только смотрит.
-- blocks - с какими блоками можно работать (null - со всеми).
alter table users add column if not exists blocks text[];
