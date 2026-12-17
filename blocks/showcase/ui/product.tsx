import { localHref, siteLang } from "@/core/site/lang";
import { trProducts } from "@/core/translate";
import { formatNumber } from "@/core/site/money";
import { sql } from "@/core/db/pg";
import { mediaUrl1 } from "@/core/media";
import { money } from "./main";

/** Страница товара на сайте. */
export default async function ProductPage({ id }: { id: string }) {
  const [p] = await sql()`
    select name, price, currency, description, attributes, sku, weight_kg, image_id
    from products where id = ${id} and status = 'published'`;
  if (!p) return null;
  // Название, описание и характеристики - на языке страницы (если переведены).
  const [tr] = await trProducts([{ id, name: p.name as string, description: p.description as string | null, attributes: p.attributes as { key: string; value: string }[] | null }]);
  Object.assign(p, { name: tr.name, description: tr.description, attributes: tr.attributes });
  const { t, lang } = await siteLang();
  const img = await mediaUrl1(p.image_id as string | null);
  const attrs = (p.attributes as { key: string; value: string }[]) ?? [];
  return (
    <>
      <a className="site-back" href={localHref("/catalog")}>
        ← {t.catalog}
      </a>
      <div className="site-product">
        {img ? <img src={img} alt="" /> : <div className="site-card-noimg" />}
        <div>
          <h1 className="site-h1">{p.name as string}</h1>
          <div className="site-price">{money(p.price as number, p.currency as string, lang)}</div>
          {p.description && (
            <div className="site-prose">
              {String(p.description)
                .split(/\n\s*\n/)
                .map((t, i) => (
                  <p key={i}>{t}</p>
                ))}
            </div>
          )}
          {(attrs.length > 0 || p.sku || p.weight_kg) && (
            <dl className="site-specs">
              {attrs.map((a, i) => (
                <div key={i} style={{ display: "contents" }}>
                  <dt>{a.key}</dt>
                  <dd>{a.value}</dd>
                </div>
              ))}
              {p.weight_kg && (
                <>
                  <dt>{t.weight}</dt>
                  <dd>
                    {formatNumber(Number(p.weight_kg), lang)} {t.kg}
                  </dd>
                </>
              )}
              {p.sku && (
                <>
                  <dt>{t.sku}</dt>
                  <dd>{String(p.sku)}</dd>
                </>
              )}
            </dl>
          )}
        </div>
      </div>
    </>
  );
}
