import { localHref, siteLang } from "@/core/site/lang";
import { formatPrice } from "@/core/site/money";
import { sql } from "@/core/db/pg";
import { mediaUrls } from "@/core/media";
import { trProducts } from "@/core/translate";

interface Product {
  id: string;
  name: string;
  price: number;
  currency: string;
  description: string | null;
  image_id: string | null;
}

export const money = (v: number, cur: string, lang = "ru") => formatPrice(Number(v), cur, lang);

/** Каталог: карточки опубликованных товаров (manifest.reads: products.published). Вид - от темы (site-*). */
export default async function Catalog() {
  const { t, lang } = await siteLang();
  let products: Product[];
  try {
    products = (await sql()`
      select id, name, price, currency, description, image_id
      from products where status = 'published'
      order by created_at desc`) as unknown as Product[];
  } catch {
    return <p className="site-muted">{t.catalog_off}</p>;
  }
  products = await trProducts(products);
  const img = await mediaUrls(products.map((p) => p.image_id));

  return (
    <>
      <h1 className="site-h1">{t.catalog}</h1>
      {!products.length ? (
        <p className="site-muted">{t.catalog_empty}</p>
      ) : (
        <div className="site-grid">
          {products.map((p) => (
            <a key={p.id} className="site-card" href={localHref(`/catalog/${p.id}`)}>
              {p.image_id && img[p.image_id] ? <img className="site-card-img" src={img[p.image_id]} alt="" loading="lazy" /> : <div className="site-card-noimg" />}
              <div className="site-card-body">
                <h3>{p.name}</h3>
                <div className="site-price">{money(p.price, p.currency, lang)}</div>
                {p.description && <p className="site-muted">{p.description.length > 110 ? p.description.slice(0, 110) + "…" : p.description}</p>}
              </div>
            </a>
          ))}
        </div>
      )}
    </>
  );
}
