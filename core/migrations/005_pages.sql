-- Таблица блока "Страницы": обычные страницы сайта (Главная, О нас, Контакты...).
create table if not exists pages (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique,
  title      text not null,
  body       text not null default '',
  image_id   uuid references media(id) on delete set null,
  is_home    boolean not null default false,
  in_menu    boolean not null default true,
  sort       int not null default 100,
  status     text not null default 'published' check (status in ('draft', 'published')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Главная страница может быть только одна.
create unique index if not exists pages_one_home on pages (is_home) where is_home;

-- Стартовые страницы, чтобы сайт сразу не был пустым.
insert into pages (slug, title, body, is_home, sort)
select 'home', 'Главная',
  E'Добро пожаловать на наш сайт!\n\nЭто стартовая страница. Чтобы изменить текст, откройте админку, блок «Страницы», и выберите «Главная».\n\n## Что можно сделать\n\n- поменять тему и цвет в блоке «Тема»\n- добавить страницы «О нас», «Услуги», «Контакты»\n- подключить другие блоки, например «Товары»',
  true, 0
where not exists (select 1 from pages);

insert into pages (slug, title, body, sort)
select 'contacts', 'Контакты', E'Напишите здесь адрес, телефон и часы работы.\n\n**Телефон:** +00 000 000 000\n\n**Email:** info@example.com', 90
where not exists (select 1 from pages where slug = 'contacts') and (select count(*) from pages) = 1;
