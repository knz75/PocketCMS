import { siteLang } from "@/core/site/lang";
import { trPage } from "@/core/translate";
import { contactAction, contactLabel, type SiteStrings } from "@/core/site/i18n";
import { sql } from "@/core/db/pg";
import { mediaUrls } from "@/core/media";
import { DeclCards, DeclForm } from "@/core/declarative/site";
import { gridCols, sectionDef, type Section, type SectionItem } from "@/core/sections";
import { RichText } from "../text";
import { resolveLink, siteContacts } from "@/core/site/links";
import { CONTACT_ICON, contactText, filledContacts } from "@/core/site/contacts";
import { Socials } from "@/core/site/socials";
import { AudioButton, AudioPlayer } from "../audio";

export interface PageData {
  title: string;
  body: string;
  image_id: string | null;
  sections: Section[];
}

/** Страница на сайте по id. */
export default async function PageView({ id }: { id: string }) {
  const [p] = await sql()`select title, body, image_id, sections from pages where id = ${id}`;
  if (!p) return null;
  // На /en/... - перевод страницы, где он есть.
  const page = await trPage(id, { title: p.title as string, body: p.body as string, image_id: p.image_id as string | null, sections: (p.sections as Section[]) ?? [] });
  return <PageBody page={page} />;
}

/**
 * Страница из секций. Каждая секция - полоса на всю ширину со своей цветовой схемой,
 * внутри - содержимое по ширине темы. editable - для предпросмотра в админке (клик по секции выбирает её).
 */
export async function PageBody({ page, editable = false }: { page: PageData; editable?: boolean }) {
  // Старые страницы: текст и картинка вверху - как первая секция «Текст».
  const legacy: Section[] = page.body.trim() || page.image_id ? [{ type: "text", text: page.body, image_id: page.image_id }] : [];
  const all = [...legacy, ...page.sections];
  // На сайте пустые секции не показываются (в редакторе видны с подсказкой): без пунктов,
  // контакты без контактов. Иначе посетитель видит пустые полосы и кнопки «в никуда».
  const contacts = await siteContacts();
  const hasContacts = filledContacts(contacts).length > 0 || !!contacts.address || !!contacts.hours;
  const ITEMS = ["features", "gallery", "testimonials", "faq", "pricing", "stats", "logos"];
  const visible = (s: Section) =>
    editable ||
    ((!ITEMS.includes(s.type) || (s.items?.length ?? 0) > 0) &&
      (s.type !== "contacts" || hasContacts || (s.items?.length ?? 0) > 0) &&
      (s.type !== "audio" || !!s.audio_id));
  const sections = all.filter(visible);
  const ids = sections.flatMap((s) => [s.image_id ?? null, s.audio_id ?? null, ...(s.items ?? []).map((i) => i.image_id ?? null)]);
  const img = await mediaUrls(ids);
  const showTitle = sections[0]?.type !== "hero";
  // Якоря для кнопок «к форме», «к контактам»: первая секция каждого вида получает id = вид.
  const anchors = new Set(sections.map((s) => s.type));
  const seen = new Set<string>();
  const ctx: Ctx = { anchors, editable, t: (await siteLang()).t };
  return (
    <div className="site-page">
      {showTitle && (
        <header className="sc sec sec-title">
          <div className="site-in">
            <h1 className="site-h1">{page.title}</h1>
          </div>
        </header>
      )}
      {sections.map((s, i) => {
        const k = i - legacy.length;
        return (
          <SectionView
            key={i}
            s={s}
            img={img}
            first={i === 0}
            ctx={ctx}
            attrs={{ ...(editable && k >= 0 ? { "data-sec": k } : {}), ...(seen.has(s.type) ? {} : (seen.add(s.type), { id: s.type })) }}
          />
        );
      })}
      {editable && !page.sections.length && (
        <div className="sec-empty">
          <div className="site-in">Страница пока пустая - добавьте секции слева.</div>
        </div>
      )}
      {editable && <script dangerouslySetInnerHTML={{ __html: EDIT_SCRIPT }} />}
    </div>
  );
}

// В предпросмотре: подсветка секции под мышью, клик выбирает её в редакторе, редактор может прокрутить к секции.
const EDIT_SCRIPT = `(function(){
var st=document.createElement('style');st.textContent='[data-sec]{cursor:pointer;position:relative}[data-sec]:hover{outline:2px dashed rgba(47,111,237,.7);outline-offset:-4px}[data-sec].ed-sel{outline:3px solid #2f6fed;outline-offset:-3px}a,button{pointer-events:none}';document.head.appendChild(st);
document.addEventListener('click',function(e){var s=e.target.closest('[data-sec]');e.preventDefault();if(s)parent.postMessage({cmsSection:+s.dataset.sec},'*')},true);
window.addEventListener('message',function(e){if(e.source!==parent||typeof e.data!=='object'||e.data===null||!('cmsSelect' in e.data))return;document.querySelectorAll('.ed-sel').forEach(function(x){x.classList.remove('ed-sel')});var s=document.querySelector('[data-sec="'+e.data.cmsSelect+'"]');if(s){s.classList.add('ed-sel');if(e.data.scroll)s.scrollIntoView({behavior:'smooth',block:'center'})}});
})();`;

type Img = Record<string, string>;

interface Ctx {
  anchors: Set<string>;
  editable: boolean;
  /** Надписи сайта на его языке */
  t: SiteStrings;
}

/** Кнопка сайта. Цель, которой нет (страница удалена, контакт не заполнен), на сайте не показывается, в редакторе - подсвечена. */
async function Btn({ label, target, ctx, className }: { label?: string; target?: string; ctx: Ctx; className: string }) {
  if (!label) return null;
  const r = await resolveLink(target, ctx.anchors);
  if ("broken" in r)
    return ctx.editable ? (
      <a className={`${className} site-btn-broken`} title={r.broken}>
        {label}
        <small>⚠ {r.broken}</small>
      </a>
    ) : null;
  return (
    <a className={className} href={r.href} {...(r.external ? { target: "_blank", rel: "noopener" } : {})}>
      {label}
    </a>
  );
}

function Buttons({ s, ctx, big = false }: { s: Section; ctx: Ctx; big?: boolean }) {
  if (!s.button_label && !s.button2_label) return null;
  return (
    <div className="site-btns">
      <Btn label={s.button_label} target={s.button_href} ctx={ctx} className={`site-btn ${big ? "lg" : ""}`} />
      <Btn label={s.button2_label} target={s.button2_href} ctx={ctx} className={`site-btn ${big ? "lg" : ""} ghost`} />
    </div>
  );
}

function Head({ s, center = false, as = "h2" }: { s: Section; center?: boolean; as?: "h1" | "h2" }) {
  if (!s.kicker && !s.title && !s.text) return null;
  const H = as;
  return (
    <div className={`sec-head ${center ? "center" : ""}`}>
      {s.kicker && <div className="sec-kicker">{s.kicker}</div>}
      {s.title && <H className={as === "h1" ? "sec-h1" : "site-h2"}>{s.title}</H>}
      {s.text && <div className="sec-lead">{s.text}</div>}
    </div>
  );
}

function Pic({ id, img, className = "" }: { id?: string | null; img: Img; className?: string }) {
  const url = id ? img[id] : undefined;
  return url ? <img className={className} src={url} alt="" loading="lazy" /> : <div className={`sec-noimg ${className}`} />;
}

async function SectionView({ s, img, first, attrs, ctx }: { s: Section; img: Img; first: boolean; attrs: Record<string, unknown>; ctx: Ctx }) {
  const def = sectionDef(s.type);
  let variant = s.variant ?? def?.preset.variant ?? "";
  const scheme = s.scheme ?? "default";
  const bg = s.image_id ? img[s.image_id] : undefined;
  // Баннер «рядом с фото» без фото выглядит пустым - показываем крупный текст по центру.
  if (s.type === "hero" && variant === "split" && !bg) variant = "center";
  if (s.type === "hero" && variant === "overlay" && !bg) variant = "center";
  const cls = [
    "sc",
    `sc-${scheme}`,
    "sec",
    `sec-${s.type}`,
    `v-${variant}`,
    first && s.type === "hero" ? "sec-first-hero" : "",
    s.type === "hero" && variant === "overlay" ? "on-img" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const wrap = (children: React.ReactNode, style?: React.CSSProperties) => (
    <section className={cls} style={style} {...attrs}>
      <div className="site-in">{children}</div>
    </section>
  );
  const items = s.items ?? [];

  switch (s.type) {
    case "hero":
      if (variant === "overlay")
        return wrap(
          <div className="hero-txt">
            <Head s={{ ...s, text: undefined }} as={first ? "h1" : "h2"} />
            {s.text && <p className="sec-lead">{s.text}</p>}
            <Buttons s={s} ctx={ctx} big />
          </div>,
          { backgroundImage: `linear-gradient(90deg, rgba(0,0,0,.62), rgba(0,0,0,.18)), url(${bg})` }
        );
      if (variant === "split")
        return wrap(
          <div className="sec-2col">
            <div className="hero-txt">
              <Head s={{ ...s, text: undefined }} as={first ? "h1" : "h2"} />
              {s.text && <p className="sec-lead">{s.text}</p>}
              <Buttons s={s} ctx={ctx} big />
            </div>
            <img className="sec-img hero-img" src={bg} alt="" />
          </div>
        );
      return wrap(
        <div className="hero-txt center">
          <Head s={{ ...s, text: undefined }} center as={first ? "h1" : "h2"} />
          {s.text && <p className="sec-lead">{s.text}</p>}
          <Buttons s={s} ctx={ctx} big />
        </div>
      );

    case "split":
      // Без фото на сайте - просто текст (серый прямоугольник-заглушка только в редакторе).
      if (!(s.image_id && img[s.image_id]) && !ctx.editable)
        return wrap(
          <div className="site-prose">
            {s.kicker && <div className="sec-kicker">{s.kicker}</div>}
            {s.title && <h2 className="site-h2">{s.title}</h2>}
            {s.text && <RichText text={s.text} />}
            <Buttons s={s} ctx={ctx} />
          </div>
        );
      return wrap(
        <div className={`sec-2col ${variant === "image-right" ? "rev" : ""}`}>
          <Pic id={s.image_id} img={img} className="sec-img" />
          <div>
            {s.kicker && <div className="sec-kicker">{s.kicker}</div>}
            {s.title && <h2 className="site-h2">{s.title}</h2>}
            {s.text && (
              <div className="site-prose">
                <RichText text={s.text} />
              </div>
            )}
            <Buttons s={s} ctx={ctx} />
          </div>
        </div>
      );

    case "features":
      return wrap(
        <>
          <Head s={s} center />
          <div className={`sec-cols n${gridCols(items.length)}`}>
            {items.map((it, j) => (
              <div key={j} className="feat">
                {variant === "steps" && <div className="feat-n">{String(j + 1).padStart(2, "0")}</div>}
                {it.image_id && img[it.image_id] && <img className="feat-img" src={img[it.image_id]} alt="" loading="lazy" />}
                {it.title && <h3>{it.title}</h3>}
                {it.text && <p>{it.text}</p>}
              </div>
            ))}
          </div>
        </>
      );

    case "gallery": {
      const pics = items.filter((it) => it.image_id && img[it.image_id]);
      // На сайте пустая галерея не показывается, в редакторе - с подсказкой.
      if (!pics.length && !("data-sec" in attrs)) return null;
      return wrap(
        <>
          <Head s={s} center />
          {pics.length ? (
            <div className="gal">
              {pics.map((it, j) => (
                <figure key={j}>
                  <img src={img[it.image_id!]} alt={it.title ?? ""} loading="lazy" />
                  {it.title && <figcaption>{it.title}</figcaption>}
                </figure>
              ))}
            </div>
          ) : (
            <p className="site-muted center">Добавьте фотографии в галерею.</p>
          )}
        </>
      );
    }

    case "testimonials":
      return wrap(
        <>
          <Head s={s} center />
          <div className={variant === "big" ? "quotes-big" : `sec-cols n${Math.min(items.length, 3)}`}>
            {items.map((it, j) => (
              <figure key={j} className="quote">
                <blockquote>{it.text}</blockquote>
                <figcaption>
                  {it.image_id && img[it.image_id] && <img src={img[it.image_id]} alt="" loading="lazy" />}
                  <span>
                    <b>{it.title}</b>
                    {it.label && <small>{it.label}</small>}
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      );

    case "faq":
      return wrap(
        <div className={variant === "side" ? "sec-side" : ""}>
          <Head s={s} center={variant !== "side"} />
          <div className="faq">
            {items.map((it, j) => (
              <details key={j} open={j === 0}>
                <summary>{it.title}</summary>
                <div className="site-prose">
                  <RichText text={it.text ?? ""} />
                </div>
              </details>
            ))}
          </div>
        </div>
      );

    case "pricing":
      return wrap(
        <>
          <Head s={s} center />
          <div className={`sec-cols n${Math.min(items.length, 3)} prices`}>
            {items.map((it, j) => (
              <div key={j} className={`price ${items.length === 3 && j === 1 ? "hot" : ""}`}>
                <h3>{it.title}</h3>
                {it.label && <div className="price-v">{it.label}</div>}
                {it.text && (
                  <ul>
                    {it.text
                      .split("\n")
                      .filter((l) => l.trim())
                      .map((l, n) => (
                        <li key={n}>{l.replace(/^[-•]\s*/, "")}</li>
                      ))}
                  </ul>
                )}
                {it.href && <Btn label={ctx.t.choose} target={it.href} ctx={ctx} className={`site-btn ${items.length === 3 && j === 1 ? "" : "ghost"}`} />}
              </div>
            ))}
          </div>
        </>
      );

    case "stats":
      return wrap(
        <>
          <Head s={s} center />
          <div className={`stats n${Math.min(items.length, 4)}`}>
            {items.map((it, j) => (
              <div key={j}>
                <b>{it.label}</b>
                <span>{it.title}</span>
              </div>
            ))}
          </div>
        </>
      );

    case "logos": {
      const logos = items.filter((it) => it.image_id && img[it.image_id]);
      return wrap(
        <>
          {s.title && <div className="sec-kicker center">{s.title}</div>}
          <div className="logos">
            {logos.length
              ? logos.map((it, j) => {
                  const pic = <img src={img[it.image_id!]} alt={it.title ?? ""} loading="lazy" />;
                  return it.href ? (
                    <a key={j} href={it.href} target="_blank" rel="noopener">
                      {pic}
                    </a>
                  ) : (
                    <span key={j}>{pic}</span>
                  );
                })
              : items.map((it, j) => <span key={j} className="logo-txt">{it.title}</span>)}
          </div>
        </>
      );
    }

    case "contacts": {
      // Телефон, мессенджеры, адрес, часы - из «Контактов сайта»; строки секции - дополнительно.
      const sc = await siteContacts();
      const filled = filledContacts(sc);
      const rows: { label: string; text: string; href?: string; icon?: string; color?: string }[] = [
        ...filled
          .filter((f) => ["phone", "email"].includes(f.def.kind))
          .map((f) => ({ label: contactLabel(f.def.kind, f.def.label, ctx.t), text: contactText(f.def.kind, f.value), href: f.href, icon: CONTACT_ICON[f.def.kind] })),
        ...(sc.address ? [{ label: ctx.t.address, text: sc.address }] : []),
        ...(sc.hours ? [{ label: ctx.t.hours, text: sc.hours }] : []),
        ...items.map((it: SectionItem) => ({ label: it.label ?? "", text: it.title ?? "", href: it.href })),
      ];
      const chats = filled.filter((f) => f.def.chat && !["phone", "email"].includes(f.def.kind));
      const socials = filled.filter((f) => !f.def.chat);
      const empty = !rows.length && !chats.length && !socials.length;
      const list = (
        <div className="contacts-box">
          <div className={variant === "split" ? "contacts" : `sec-cols n${gridCols(rows.length)} contacts`}>
            {rows.map((r, j) => (
              <div key={j} className="contact">
                <small>{r.label}</small>
                {r.href ? <a href={r.href}>{r.text}</a> : <span>{r.text}</span>}
              </div>
            ))}
          </div>
          {chats.length > 0 && (
            <div className="chat-btns">
              {chats.map((f) => (
                <a key={f.def.kind} className="chat-btn" href={f.href} target="_blank" rel="noopener" title={contactAction(f.def, ctx.t)} style={{ "--c": f.def.color } as React.CSSProperties}>
                  <svg viewBox="0 0 24 24" aria-hidden>
                    <path d={CONTACT_ICON[f.def.kind]} />
                  </svg>
                  {f.def.label}
                </a>
              ))}
            </div>
          )}
          {socials.length > 0 && <Socials list={socials} />}
          {empty && ctx.editable && <p className="site-muted">Впишите телефон, мессенджеры и адрес в «Настройках сайта» (меню админки → Настройки) - они появятся здесь.</p>}
        </div>
      );
      return wrap(
        <div className={variant === "split" ? "sec-side" : ""}>
          <div>
            <Head s={s} center={variant !== "split"} />
            {variant === "split" && <Buttons s={s} ctx={ctx} />}
          </div>
          {list}
          {variant !== "split" && (
            <div className="center">
              <Buttons s={s} ctx={ctx} />
            </div>
          )}
        </div>
      );
    }

    case "text":
      return wrap(
        <div className={`site-prose ${variant === "center" ? "center" : ""} ${variant === "lead" ? "lead" : ""}`}>
          {s.image_id && img[s.image_id] && <img className="site-hero" src={img[s.image_id]} alt="" />}
          {s.kicker && <div className="sec-kicker">{s.kicker}</div>}
          {s.title && <h2 className="site-h2">{s.title}</h2>}
          {s.text && <RichText text={s.text} />}
        </div>
      );

    case "button":
      if (variant === "plain")
        return wrap(
          <div className="cta-plain">
            {s.title && <h2 className="site-h2">{s.title}</h2>}
            {s.text && <p className="sec-lead">{s.text}</p>}
            <Buttons s={s} ctx={ctx} big />
          </div>
        );
      return wrap(
        <div className="cta-band">
          <div>
            {s.title && <h2 className="site-h2">{s.title}</h2>}
            {s.text && <p className="sec-lead">{s.text}</p>}
          </div>
          <Buttons s={s} ctx={ctx} big />
        </div>
      );

    case "records": {
      const cards = await DeclCards({ blockId: s.block!, limit: s.limit ?? 6, empty: false });
      if (!cards) return null;
      return wrap(
        <>
          <Head s={s} />
          {cards}
        </>
      );
    }

    case "audio": {
      const src = s.audio_id ? img[s.audio_id] : undefined;
      if (!src && !ctx.editable) return null;
      const play = src ? variant === "player" ? <AudioPlayer src={src} /> : <AudioButton src={src} label={s.button_label} /> : <div className="sec-noimg audio-empty" />;
      if (s.image_id && img[s.image_id])
        return wrap(
          <div className="sec-2col">
            <Pic id={s.image_id} img={img} className="sec-img" />
            <div className="audio-side">
              <Head s={s} />
              <div className="site-btns">{play}</div>
            </div>
          </div>
        );
      return wrap(
        <div className="audio-center">
          <Head s={s} center />
          <div className="site-btns">{play}</div>
        </div>
      );
    }

    case "form":
      return wrap(
        <div className={variant === "center" ? "form-center" : "sec-side"}>
          <Head s={s} center={variant === "center"} />
          <DeclForm blockId={s.block!} hideTitle={!!s.title} />
        </div>
      );
  }
}

