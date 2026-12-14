import "server-only";
import { sql } from "@/core/db/pg";
import { getSettings } from "@/core/db/settings";

/**
 * Валюта товаров - валюта сайта из «Настроек сайта» (как «валюта магазина» в Shopify).
 * Для старых установок, где её не выбирали, - валюта последнего товара; иначе PLN.
 */
export async function defaultCurrency(): Promise<string> {
  const site = (await getSettings()).currency;
  if (site) return site;
  const [last] = await sql()`select currency from products order by created_at desc limit 1`;
  return last?.currency ? String(last.currency) : "PLN";
}
