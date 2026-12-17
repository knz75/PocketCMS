import { localHref, siteLang, type SiteLang } from "@/core/site/lang";
import { trRecords, trSpec } from "../translate";
import { formatDate, formatNumber, formatWithUnit } from "@/core/site/money";
import "server-only";
import { getBlock } from "../registry";
import { mediaUrls } from "../media";
import { fileInfos, humanSize } from "../files";
import { RichText } from "../ui/rich-text";
import { computeTotals, getRecord, listRecords, resolveRefs, type RecordData, type RefInfo } from "./records";
import PublicForm from "./public-form";
import { publicFields, statusColor, type BlockSpec, type SpecField } from "./spec";
import { specOf } from "./server";

/**
 * Страницы сайта загруженного блока. Разметка - общие классы site-*, вид задаёт тема.
 * Выводятся только поля, не помеченные public: false.
 */
async function spec(blockId: string): Promise<BlockSpec | null> {
  const b = await getBlock(blockId);
  const s = b && b.status === "active" ? specOf(b) : null;
  // Подписи блока на языке страницы (/en/...).
  return s ? trSpec(s) : null;
}

type L = Pick<SiteLang, "lang" | "t">;

function Value({ f, v, img, refs, full, L, opt }: { f: SpecField; v: RecordData[string]; img: Record<string, string>; refs: Record<string, RefInfo>; full?: boolean; L: L; opt?: Record<string, string> }) {
  if (v === null || v === undefined || v === "") return null;
  switch (f.type) {
    case "ref": {
      const r = refs[String(v)];
      if (!r) return null;
      return r.href ? <a href={localHref(r.href)}>{r.title}</a> : <>{r.title}</>;
    }
    case "number":
      // Разряды - только у величин с единицей (цены, площади); год или номер выводятся как есть.
      return <>{f.suffix ? formatWithUnit(Number(v), f.suffix, L.lang) : String(v)}</>;
    case "checkbox":
      return <>{v ? L.t.yes : L.t.no}</>;
    case "select":
      return <>{opt?.[String(v)] ?? String(v)}</>;
    case "date":
      return <>{formatDate(String(v), L.lang)}</>;
    case "url":
      return <a href={String(v)} rel="nofollow noopener" target="_blank">{String(v).replace(/^https?:\/\//, "").slice(0, 60)}</a>;
    case "email":
      return <a href={`mailto:${v}`}>{String(v)}</a>;
    case "phone":
      return <a href={`tel:${String(v).replace(/[^\d+]/g, "")}`}>{String(v)}</a>;
    case "image":
      return img[String(v)] ? <img src={img[String(v)]} alt="" loading="lazy" /> : null;
    case "file":
      // В карте img для файлов лежит «имя · размер» (id файлов и картинок не пересекаются).
      return img[String(v)] ? (
        <a className="site-file-link" href={`/files/${String(v)}`} download>
          📎 {img[String(v)]}
        </a>
      ) : null;
    case "richtext":
      return full ? <RichText text={String(v)} /> : <>{short(String(v))}</>;
    case "textarea":
      return full ? <>{String(v).split(/\n\s*\n/).map((t, i) => <p key={i}>{t}</p>)}</> : <>{short(String(v))}</>;
    default:
      return <>{String(v)}</>;
  }
}

const short = (t: string) => {
  const s = t.replace(/[#*\[\]()]/g, "").replace(/\s+/g, " ").trim();
  return s.length > 120 ? s.slice(0, 120) + "…" : s;
};

const imageIds = (s: BlockSpec, rows: RecordData[]) => rows.flatMap((d) => s.fields.filter((f) => f.type === "image").map((f) => d[f.key] as string | null));
const fileIds = (s: BlockSpec, rows: RecordData[]) => rows.flatMap((d) => s.fields.filter((f) => f.type === "file").map((f) => d[f.key] as string | null));

/** Картинки (id -> адрес) и файлы (id -> «имя · размер») одной картой. */
async function mediaMap(s: BlockSpec, rows: RecordData[]): Promise<Record<string, string>> {
  const files = await fileInfos(fileIds(s, rows));
  return { ...(await mediaUrls(imageIds(s, rows))), ...Object.fromEntries(Object.values(files).map((f) => [f.id, `${f.name} · ${humanSize(f.size)}`])) };
}

export async function DeclList({ blockId }: { blockId: string }) {
  const s = await spec(blockId);
  const L = await siteLang();
  if (!s?.site) return null;
  return (
    <>
      <h1 className="site-h1">{s.site.title}</h1>
      {s.site.intro && (
        <div className="site-prose">
          <RichText text={s.site.intro} />
        </div>
      )}
      <DeclCards blockId={blockId} />
      {s.form && !s.form.path && <DeclForm blockId={blockId} />}
    </>
  );
}

/** Карточки записей блока (страница раздела и секция «записи» на любой странице). */
export async function DeclCards({ blockId, limit = 200, empty = true, title }: { blockId: string; limit?: number; empty?: boolean; title?: string }) {
  const s = await spec(blockId);
  const L = await siteLang();
  if (!s) return null;
  const rows = await trRecords(s, await listRecords(s, { publishedOnly: true, limit }));
  const img = await mediaMap(s, rows.map((r) => r.data));
  const refs = await resolveRefs(s, rows.map((r) => r.data));
  const href = (slug: string) => (s.site?.detail ? localHref(`/${s.site.path}/${slug}`) : undefined);
  const cardFields = (s.site?.card ?? []).map((k) => s.fields.find((f) => f.key === k)!).filter((f) => f && f.public !== false);
  // Секция страницы без записей не показывается вовсе (и её заголовок тоже).
  if (!rows.length && !empty) return null;
  return (
    <>
      {title && <h2>{title}</h2>}
      {!rows.length ? (
        <p className="site-muted">{L.t.list_empty}</p>
      ) : (
        <div className={s.site?.layout === "list" ? "site-list" : "site-grid"}>
          {rows.map((r) => {
            const Tag = href(r.slug) ? "a" : "div";
            const im = s.image_field ? img[String(r.data[s.image_field])] : null;
            return (
              <Tag key={r.id} className="site-card" href={href(r.slug)}>
                {s.image_field && (im ? <img className="site-card-img" src={im} alt="" loading="lazy" /> : <div className="site-card-noimg" />)}
                <div className="site-card-body">
                  <h3>{String(r.data[s.title_field] ?? "")}</h3>
                  {s.status_public && <Stage s={s} stage={r.stage} />}
                  {cardFields.map((f) =>
                    // На карточке нет подписей полей: «да» у галочки - это её название («✓ Готов обменять»), «нет» не показываем.
                    f.type === "checkbox" ? (
                      r.data[f.key] === true ? (
                        <div key={f.key} className="site-muted">
                          ✓ {f.label}
                        </div>
                      ) : null
                    ) : r.data[f.key] == null || r.data[f.key] === "" ? null : (
                      <div key={f.key} className={f.type === "number" && f.suffix ? "site-price" : "site-muted"}>
                        <Value f={f} v={r.data[f.key]} img={img} refs={refs} L={L} opt={s.option_labels?.[f.key]} />
                      </div>
                    )
                  )}
                </div>
              </Tag>
            );
          })}
        </div>
      )}
    </>
  );
}

export async function DeclItem({ blockId, id }: { blockId: string; id: string }) {
  const s = await spec(blockId);
  const L = await siteLang();
  if (!s?.site) return null;
  const r0 = await getRecord(s, id);
  if (!r0 || r0.status !== "published") return null;
  const [r] = await trRecords(s, [r0]);
  const img = await mediaMap(s, [r.data]);
  const refs = await resolveRefs(s, [r.data]);
  const totals = (await computeTotals(s, r.id)).filter((t) => t.public && t.value !== null);
  const main = s.image_field ? img[String(r.data[s.image_field])] : null;
  const rest = publicFields(s).filter((f) => f.key !== s.title_field && f.key !== s.image_field);
  const long = rest.filter((f) => f.type === "richtext" || f.type === "textarea" || f.type === "image");
  const short = rest.filter((f) => !long.includes(f));
  return (
    <>
      <a className="site-back" href={localHref(`/${s.site.path}`)}>
        ← {s.site.title}
      </a>
      <div className={main ? "site-product" : ""}>
        {main && <img src={main} alt="" />}
        <div>
          <h1 className="site-h1">{String(r.data[s.title_field] ?? "")}</h1>
          {s.status_public && <Stage s={s} stage={r.stage} />}
          {totals.length > 0 && (
            <dl className="site-specs">
              {totals.map((t) => (
                <div key={t.key} style={{ display: "contents" }}>
                  <dt>{t.label}</dt>
                  <dd>
                    {t.suffix ? formatWithUnit(t.value!, t.suffix, L.lang) : formatNumber(t.value!, L.lang)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {short.some((f) => r.data[f.key] != null && r.data[f.key] !== "") && (
            <dl className="site-specs">
              {short.map((f) =>
                r.data[f.key] == null || r.data[f.key] === "" ? null : (
                  <div key={f.key} style={{ display: "contents" }}>
                    <dt>{f.label}</dt>
                    <dd>
                      <Value f={f} v={r.data[f.key]} img={img} refs={refs} L={L} opt={s.option_labels?.[f.key]} />
                    </dd>
                  </div>
                )
              )}
            </dl>
          )}
          {long.map((f) =>
            r.data[f.key] ? (
              <div key={f.key} className="site-prose">
                <Value f={f} v={r.data[f.key]} img={img} refs={refs} full L={L} />
              </div>
            ) : null
          )}
        </div>
      </div>
    </>
  );
}

function Stage({ s, stage }: { s: BlockSpec; stage: string | null }) {
  const st = s.statuses?.find((x) => x.key === stage);
  return st ? <div><span className={`site-stage stage-${statusColor(s, st.key)}`}>{st.label}</span></div> : null;
}

/** Форма блока для посетителей: под списком, на своей странице или в секции страницы. */
export async function DeclForm({ blockId, hideTitle = false }: { blockId: string; hideTitle?: boolean }) {
  const s = await spec(blockId);
  const L = await siteLang();
  if (!s?.form) return null;
  const fields = s.form.fields.map((k) => s.fields.find((f) => f.key === k)).filter((f): f is SpecField => !!f);
  const { t } = await siteLang();
  const ft = { form_send: t.form_send, form_sending: t.form_sending, form_thanks: t.form_thanks, form_failed: t.form_failed, form_offline: t.form_offline, form_to_pay: t.form_to_pay };
  return <PublicForm blockId={s.id} form={s.form} fields={fields} hideTitle={hideTitle} t={ft} options={s.option_labels} />;
}

/** Отдельная страница формы (form.path). */
export async function DeclFormPage({ blockId }: { blockId: string }) {
  return (
    <div className="site-prose">
      <DeclForm blockId={blockId} />
    </div>
  );
}
