-- Статусы (этапы) записей загруженных блоков: "Принят", "В работе", "Готов".
-- Отдельно от status (черновик / опубликовано): это видимость на сайте, а stage - этап работы.
alter table block_records add column if not exists stage text;
create index if not exists block_records_stage_idx on block_records (block_id, stage);
-- Поиск записей, которые ссылаются на данную (поле-связь хранит id записи в data).
create index if not exists block_records_data_idx on block_records using gin (data jsonb_path_ops);
