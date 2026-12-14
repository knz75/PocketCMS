import "server-only";
import postgres from "postgres";
import { databaseUrl, isEmbedded } from "./config";

// Единственный доступ к базе: прямое подключение, только на сервере.
// Адрес берётся из data/config.json (пишет мастер установки) или из DATABASE_URL.
// Подходит любой PostgreSQL 13+: локальный, на VPS, в облаке.
const g = globalThis as unknown as { __pg?: postgres.Sql; __pgUrl?: string };

const asNumber = (oid: number) => ({
  to: oid,
  from: [oid],
  serialize: (v: unknown) => String(v),
  parse: (v: string) => Number(v),
});

export const PG_OPTIONS = {
  prepare: false, // работает и через pgbouncer в transaction mode
  onnotice: () => {},
  types: {
    numeric: asNumber(1700), // цены и вес -> number
    bigint: asNumber(20), // bigserial (id событий) -> number
  },
};

export function sql(): postgres.Sql {
  const url = databaseUrl();
  if (!url) throw new Error("База данных ещё не подключена - откройте /install");
  if (g.__pg && g.__pgUrl !== url) {
    // Адрес базы сменили в мастере установки - старый пул закрываем.
    void g.__pg.end({ timeout: 1 });
    g.__pg = undefined;
  }
  if (!g.__pg) {
    g.__pgUrl = url;
    // Встроенная база обслуживает запросы по одному - одно соединение.
    g.__pg = postgres(url, { ...PG_OPTIONS, max: isEmbedded() ? 1 : Number(process.env.DATABASE_POOL_MAX) || 5 });
  }
  return g.__pg;
}
