-- v1.5: контакты сайта в одном месте (settings.contacts), кнопки ведут к секциям страницы.
-- 1) В секциях «Контакты» убираются строки-примеры из заготовок (+00 000 000 000, +48 000 000 000):
--    телефон, мессенджеры, адрес и часы теперь берутся из «Оформление → Контакты сайта».
-- 2) Стартовая главная без секции контактов получает её в конце (перед призывом),
--    а кнопки «Связаться» на страницах, где есть секция контактов, ведут к ней (#contacts),
--    если отдельной страницы /contacts нет.

update pages set sections = (
  select jsonb_agg(case
    when e->>'type' = 'contacts' and (e->'items' @> '[{"title":"+00 000 000 000"}]' or e->'items' @> '[{"title":"+48 000 000 000"}]') then e - 'items'
    else e end order by i)
  from jsonb_array_elements(sections) with ordinality as t(e, i))
where sections @> '[{"type":"contacts","items":[{"title":"+00 000 000 000"}]}]'
   or sections @> '[{"type":"contacts","items":[{"title":"+48 000 000 000"}]}]';

update pages set sections = (sections - (-1)) || jsonb_build_array(
  '{"type":"contacts","variant":"split","title":"Свяжитесь с нами","text":"Позвоните или напишите в удобный мессенджер - ответим в течение часа в рабочее время."}'::jsonb,
  sections->-1)
where is_home
  and sections @> '[{"type":"hero","title":"Расскажите здесь главное о вашем деле"}]'
  and not sections @> '[{"type":"contacts"}]'
  and sections->-1->>'type' = 'button';

update pages set sections = replace(replace(sections::text, '"button_href": "/contacts"', '"button_href": "#contacts"'), '"button2_href": "/contacts"', '"button2_href": "#contacts"')::jsonb
where sections @> '[{"type":"contacts"}]'
  and sections::text like '%"/contacts"%'
  and not exists (select 1 from pages p where p.slug = 'contacts' and p.status = 'published');
