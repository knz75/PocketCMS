-- v1.4: страница целиком состоит из секций.
-- 1) Нетронутая стартовая главная («Это стартовая страница…») заменяется готовой главной из секций,
--    нетронутые «Контакты» - секцией контактов. Чужие тексты не трогаем.
-- 2) У остальных страниц текст и картинка вверху становятся первой секцией «Текст».

update pages set body = '', image_id = null, sections = '[
  {"type":"hero","variant":"center","kicker":"Добро пожаловать","title":"Расскажите здесь главное о вашем деле","text":"Это пример главной страницы. Каждая полоса - секция: откройте «Страницы» в админке и поменяйте тексты, фото и порядок под себя.","button_label":"Связаться с нами","button_href":"/contacts"},
  {"type":"features","variant":"cards","kicker":"Почему мы","title":"Три причины выбрать нас","items":[
    {"title":"Качество","text":"Делаем на совесть и отвечаем за результат."},
    {"title":"Сроки","text":"Соблюдаем сроки, о которых договорились."},
    {"title":"Честные цены","text":"Цена известна заранее, без скрытых доплат."}]},
  {"type":"split","variant":"image-left","scheme":"alt","kicker":"О нас","title":"Расскажите свою историю","text":"Как начиналось дело, что для вас важно и чем вы отличаетесь от других. Добавьте сюда фото мастерской, команды или товара."},
  {"type":"stats","variant":"row","items":[{"label":"10+","title":"лет опыта"},{"label":"500","title":"довольных клиентов"},{"label":"24/7","title":"на связи"}]},
  {"type":"testimonials","variant":"cards","scheme":"alt","title":"Отзывы клиентов","items":[
    {"text":"Всё сделали быстро и аккуратно. Рекомендую!","title":"Анна","label":"Варшава"},
    {"text":"Приятно работать с людьми, которые знают своё дело.","title":"Марек","label":"Краков"},
    {"text":"Обращаюсь уже второй раз, всегда доволен.","title":"Ольга","label":"Гданьск"}]},
  {"type":"faq","variant":"side","title":"Частые вопросы","text":"Не нашли ответ - напишите нам.","items":[
    {"title":"Сколько это стоит?","text":"Цена зависит от объёма работ. Напишите нам - посчитаем бесплатно."},
    {"title":"Как быстро вы делаете?","text":"Обычно от 3 до 7 дней."},
    {"title":"Есть ли гарантия?","text":"Да, на все работы - 12 месяцев."}]},
  {"type":"button","variant":"band","scheme":"accent","title":"Готовы начать?","text":"Оставьте заявку - перезвоним и всё расскажем.","button_label":"Связаться","button_href":"/contacts"}
]'::jsonb || sections
where is_home and body like 'Добро пожаловать на наш сайт!%Это стартовая страница.%';

update pages set body = '', sections = '[
  {"type":"contacts","variant":"split","title":"Свяжитесь с нами","text":"Ответим в течение часа в рабочее время.","items":[
    {"label":"Телефон","title":"+00 000 000 000"},
    {"label":"Почта","title":"info@example.com","href":"mailto:info@example.com"},
    {"label":"Адрес","title":"Город, улица, дом"},
    {"label":"Часы работы","title":"Пн-Пт 9:00-18:00"}]}
]'::jsonb || sections
where slug = 'contacts' and body like 'Напишите здесь адрес, телефон и часы работы.%';

update pages set
  sections = jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('type', 'text', 'variant', 'normal', 'text', nullif(body, ''), 'image_id', image_id))) || sections,
  body = '', image_id = null
where body <> '' or image_id is not null;
