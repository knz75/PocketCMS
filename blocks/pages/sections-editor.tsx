"use client";
import { __ } from "@/core/i18n/admin";
import { useEffect, useState } from "react";
import ImageField from "@/core/ui/image-field";
import AudioField from "@/core/ui/audio-field";
import { useRouter } from "next/navigation";
import { CONTACT_KINDS } from "@/core/site/contacts";
import { SCHEMES, SECTION_TYPES, newSection, sectionDef, type Section, type SectionItem, type SectionType } from "@/core/sections";
import { pagesAct } from "./ui/list";

interface Blk {
  id: string;
  title: string;
  active: boolean;
  form: boolean;
}

/** Каталог секций: карточки с описанием, как «Добавить секцию» в редакторах тем. */
export function SectionPicker({ onPick, onClose }: { onPick: (t: SectionType) => void; onClose: () => void }) {
  return (
    <div className="sec-picker">
      <div className="sec-picker-h">
        <b>{__("Добавить секцию")}</b>
        <button type="button" className="btn sm" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="sec-picker-grid">
        {SECTION_TYPES.map((t) => (
          <button key={t.type} type="button" onClick={() => onPick(t.type)}>
            <i>{t.icon}</i>
            <b>{__(t.label)}</b>
            <small>{__(t.hint)}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

const SCHEME_SWATCH: Record<string, string> = { default: "var(--sw-bg)", alt: "var(--sw-alt)", accent: "var(--sw-accent)", dark: "var(--sw-dark)" };

/** Настройки одной секции: вариант, цвет, поля и элементы - всё по описанию вида секции. */
export function SectionSettings({
  s,
  onChange,
  blocks,
  links,
  pageTypes,
  onBlocksChanged,
}: {
  s: Section;
  onChange: (s: Section) => void;
  blocks: Blk[];
  links: SiteLinks;
  /** какие секции есть на этой странице - для кнопок «к форме», «к контактам» */
  pageTypes: string[];
  onBlocksChanged?: () => void;
}) {
  const [leadNote, setLeadNote] = useState("");
  const def = sectionDef(s.type)!;
  // Поменяли текст, картинку, кнопку или пункты - секция больше не «пример».
  const CONTENT = ["kicker", "title", "text", "image_id", "audio_id", "items", "button_label", "button2_label", "block"];
  const set = (p: Partial<Section>) => onChange({ ...s, ...p, ...(Object.keys(p).some((k) => CONTENT.includes(k)) ? { sample: undefined } : {}) });
  const has = (f: string) => (def.fields as string[]).includes(f);
  const variant = s.variant ?? def.preset.variant;
  const inp = (k: keyof Section, label: string, ph = "", area = 0) => (
    <label className="field">
      <span>{label}</span>
      {area ? (
        <textarea rows={area} value={(s[k] as string) ?? ""} placeholder={ph && __(ph)} onChange={(e) => set({ [k]: e.target.value })} />
      ) : (
        <input value={(s[k] as string) ?? ""} placeholder={ph && __(ph)} onChange={(e) => set({ [k]: e.target.value })} />
      )}
    </label>
  );
  const items = s.items ?? [];
  const setItem = (j: number, p: Partial<SectionItem>) => set({ items: items.map((it, n) => (n === j ? { ...it, ...p } : it)) });
  const moveItem = (j: number, d: number) => {
    const n = j + d;
    if (n < 0 || n >= items.length) return;
    const next = [...items];
    [next[j], next[n]] = [next[n], next[j]];
    set({ items: next });
  };

  return (
    <div className="sec-set">
      {def.variants.length > 1 && (
        <div className="tok">
          <span>{__("Вид")}</span>
          <div className="seg wrap">
            {def.variants.map((v) => (
              <button key={v.v} type="button" className={variant === v.v ? "on" : ""} onClick={() => set({ variant: v.v })}>
                {__(v.label)}
              </button>
            ))}
          </div>
        </div>
      )}
      {!(s.type === "hero" && variant === "overlay") && (
        <div className="tok">
          <span>{__("Цвет секции")}</span>
          <div className="schemes">
            {SCHEMES.map((c) => (
              <button key={c.v} type="button" title={__(c.label)} className={(s.scheme ?? "default") === c.v ? "on" : ""} onClick={() => set({ scheme: c.v })}>
                <i style={{ background: SCHEME_SWATCH[c.v] }} />
                {__(c.label)}
              </button>
            ))}
          </div>
        </div>
      )}
      {has("kicker") && inp("kicker", __("Надпись над заголовком"), __("Например: О нас"))}
      {has("title") && inp("title", s.type === "logos" ? __("Подпись над логотипами") : __("Заголовок"))}
      {has("text") && inp("text", __("Текст"), "", s.type === "text" || s.type === "split" ? 8 : 3)}
      {s.type === "text" || s.type === "split" ? (
        <small className="muted hint">
          {__("Пустая строка - новый абзац ·")}{" "}<code>## </code>{" "}{__("подзаголовок ·")}{" "}<code>- </code>{" "}{__("список ·")}{" "}<code>{__("**жирный**")}</code> · <code>{__("[текст](/adres)")}</code>
        </small>
      ) : null}
      {has("image") && (
        <ImageField
          label={s.type === "hero" ? (variant === "overlay" ? __("Фото на фон") : __("Фото")) : s.type === "text" ? __("Картинка над текстом") : s.type === "audio" ? __("Обложка (необязательно)") : __("Фото")}
          value={s.image_id ?? null}
          onChange={(v) => set({ image_id: v })}
        />
      )}
      {has("audio") && (
        <>
          <AudioField label={__("Звук")} value={s.audio_id ?? null} onChange={(v) => set({ audio_id: v })} />
          {variant !== "player" && inp("button_label", __("Надпись на кнопке"), __("Слушать"))}
        </>
      )}
      {has("button") && (
        <div className="row2">
          {inp("button_label", __("Кнопка: надпись"), __("Записаться"))}
          <LinkPicker label={__("Куда ведёт")} value={s.button_href ?? ""} onChange={(v) => set({ button_href: v })} links={links} pageTypes={pageTypes} />
        </div>
      )}
      {has("button2") && (
        <div className="row2">
          {inp("button2_label", __("Вторая кнопка (необязательно)"), __("Подробнее"))}
          <LinkPicker label={__("Куда ведёт")} value={s.button2_href ?? ""} onChange={(v) => set({ button2_href: v })} links={links} pageTypes={pageTypes} />
        </div>
      )}
      {(has("block") || has("form_block")) && (
        <label className="field">
          <span>{has("form_block") ? __("Форма какого раздела") : __("Записи какого раздела")}</span>
          <select value={s.block ?? ""} onChange={(e) => set({ block: e.target.value })}>
            <option value="">{__("— выберите —")}</option>
            {blocks
              .filter((b) => (has("form_block") ? b.form : true))
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {__(b.title)}
                  {b.active ? "" : __(" (выключен)")}
                </option>
              ))}
          </select>
          {has("block") && !blocks.length && <small className="muted">{__("Своих разделов пока нет - сначала добавьте раздел.")}</small>}
        </label>
      )}
      {has("form_block") && !s.block && (
        <LeadFormButton
          onDone={(id, note) => {
            onBlocksChanged?.();
            set({ block: id });
            setLeadNote(note);
          }}
        />
      )}
      {leadNote && <div className="msg ok small">{leadNote}</div>}
      {has("limit") && (
        <label className="field">
          <span>{__("Сколько показать")}</span>
          <input type="number" min={1} max={24} value={s.limit ?? 6} onChange={(e) => set({ limit: Number(e.target.value) })} />
        </label>
      )}
      {def.item && (
        <div className="sec-items">
          <div className="sec-items-h">
            <b>
              {__(def.item.name)}: {items.length}
            </b>
          </div>
          {items.map((it, j) => (
            <details key={j} className="sec-item" open={items.length <= 1}>
              <summary>
                <span>{it.title || it.label || it.text?.slice(0, 40) || `${def.item!.name} ${j + 1}`}</span>
                <span className="spacer" />
                <button type="button" className="ico" title={__("Выше")} onClick={(e) => (e.preventDefault(), moveItem(j, -1))} disabled={j === 0}>
                  ↑
                </button>
                <button type="button" className="ico" title={__("Ниже")} onClick={(e) => (e.preventDefault(), moveItem(j, 1))} disabled={j === items.length - 1}>
                  ↓
                </button>
                <button type="button" className="ico danger" title={__("Убрать")} onClick={(e) => (e.preventDefault(), set({ items: items.filter((_, n) => n !== j) }))}>
                  ✕
                </button>
              </summary>
              {def.item!.fields.map((f) =>
                f === "image" ? (
                  <ImageField key={f} label={__("Картинка")} value={it.image_id ?? null} onChange={(v) => setItem(j, { image_id: v })} />
                ) : f === "text" ? (
                  <label key={f} className="field">
                    <span>{def.item!.textName ?? __("Текст")}</span>
                    <textarea rows={3} value={it.text ?? ""} onChange={(e) => setItem(j, { text: e.target.value })} />
                  </label>
                ) : f === "href" ? (
                  <LinkPicker key={f} label={__("Ссылка (необязательно)")} value={it.href ?? ""} onChange={(v) => setItem(j, { href: v })} links={links} pageTypes={pageTypes} optional />
                ) : (
                  <label key={f} className="field">
                    <span>{f === "title" ? (def.item!.titleName ?? __("Заголовок")) : (def.item!.labelName ?? __("Подпись"))}</span>
                    <input
                      value={(it[f] as string) ?? ""}
                      onChange={(e) => setItem(j, { [f]: e.target.value })}
                    />
                  </label>
                )
              )}
            </details>
          ))}
          {items.length < def.item.max && (
            <button type="button" className="btn sm" onClick={() => set({ items: [...items, {}] })}>
              + {__(def.item.name)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export interface SiteLinks {
  pages: { href: string; title: string }[];
  /** заполненные контакты сайта */
  contacts: string[];
}

/** Куда могут вести кнопки: страницы, адреса разделов, контакты сайта. */
export function useSiteLinks(): SiteLinks {
  const [links, setLinks] = useState<SiteLinks>({ pages: [], contacts: [] });
  useEffect(() => {
    fetch("/api/site/links")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setLinks(d))
      .catch(() => {});
  }, []);
  return links;
}

const ANCHORS: { type: string; label: string }[] = [
  { type: "form", label: "К форме заявки" },
  { type: "contacts", label: "К контактам" },
  { type: "pricing", label: "К ценам" },
  { type: "features", label: "К преимуществам" },
  { type: "gallery", label: "К галерее" },
  { type: "faq", label: "К вопросам" },
  { type: "testimonials", label: "К отзывам" },
  { type: "records", label: "К записям раздела" },
];

/**
 * Куда ведёт кнопка - выбор из того, что есть, а не ввод адреса руками:
 * страница сайта, секция этой страницы, контакт из «Контактов сайта» или своя ссылка.
 */
export function LinkPicker({
  label,
  value,
  onChange,
  links,
  pageTypes,
  optional = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  links: SiteLinks;
  pageTypes: string[];
  optional?: boolean;
}) {
  const known =
    !value ||
    links.pages.some((p) => p.href === value) ||
    (value.startsWith("#") && ANCHORS.some((a) => "#" + a.type === value)) ||
    (value.startsWith("contact:") && CONTACT_KINDS.some((d) => "contact:" + d.kind === value));
  const [custom, setCustom] = useState(!known);
  // Предупреждение: цели нет на сайте - кнопка не появится.
  let warn = "";
  if (value.startsWith("#") && !pageTypes.includes(value.slice(1))) warn = __("На этой странице нет такой секции - добавьте её, иначе кнопки не будет видно.");
  else if (value.startsWith("contact:") && !links.contacts.includes(value.slice(8)))
    warn = __("Этот контакт не заполнен в «Настройках сайта» - пока кнопки не будет видно.");
  else if (value.startsWith("/") && links.pages.length && !links.pages.some((p) => p.href === value.split(/[?#]/)[0]))
    warn = __("Страницы {0} нет на сайте - кнопки не будет видно.", { 0: value });
  return (
    <label className="field">
      <span>{label}</span>
      <select
        value={custom ? "__custom" : value}
        onChange={(e) => {
          if (e.target.value === "__custom") return setCustom(true);
          setCustom(false);
          onChange(e.target.value);
        }}
      >
        <option value="">{optional ? __("— никуда —") : __("— выберите —")}</option>
        <optgroup label={__("На этой странице")}>
          {ANCHORS.map((a) => (
            <option key={a.type} value={"#" + a.type}>
              ↓ {__(a.label)}
              {pageTypes.includes(a.type) ? "" : __(" (секции нет)")}
            </option>
          ))}
          <option value="#top">{__("↑ Наверх")}</option>
        </optgroup>
        <optgroup label={__("Связаться")}>
          {/* только заполненные в «Настройках сайта» (и уже выбранный, даже если его стёрли) */}
          {CONTACT_KINDS.filter((d) => d.chat && (links.contacts.includes(d.kind) || value === "contact:" + d.kind)).map((d) => (
            <option key={d.kind} value={"contact:" + d.kind}>
              {__(d.action)}
              {links.contacts.includes(d.kind) ? "" : __(" (не заполнено)")}
            </option>
          ))}
          {!links.contacts.some((k) => CONTACT_KINDS.find((d) => d.kind === k)?.chat) && (
            <option disabled value="__none">
              {__("телефон и мессенджеры - в «Настройках сайта»")}
            </option>
          )}
        </optgroup>
        <optgroup label={__("Страница сайта")}>
          {links.pages.map((p) => (
            <option key={p.href} value={p.href}>
              {__(p.title)} ({p.href})
            </option>
          ))}
        </optgroup>
        <option value="__custom">{__("Своя ссылка…")}</option>
      </select>
      {custom && <input value={value} placeholder={__("https://… или /adres")} onChange={(e) => onChange(e.target.value)} />}
      {warn && <small className="warn">⚠ {warn}</small>}
    </label>
  );
}

export function useSectionBlocks(): [Blk[], () => void] {
  const [blocks, setBlocks] = useState<Blk[]>([]);
  const load = () => {
    pagesAct<Blk[]>("section_blocks").then(setBlocks).catch(() => setBlocks([]));
  };
  useEffect(load, []);
  return [blocks, load];
}

/** «Создать форму заявки»: подключает готовый блок «Заявки с сайта» и уведомление о новой заявке. */
function LeadFormButton({ onDone }: { onDone: (id: string, note: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const router = useRouter();
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/site/lead-form", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? __("Не получилось"));
      router.refresh();
      onDone(
        d.id,
        d.notify
          ? __("Готово: заявки попадают в раздел «{0}», а вам сразу приходит сообщение ({1}).", { 0: d.title, 1: d.notify === "telegram" ? "Telegram" : "почта" })
          : __("Готово: заявки попадают в раздел «{0}». Чтобы узнавать о них сразу, подключите Telegram или почту в «Уведомлениях».", { 0: d.title })
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lead-make">
      <button type="button" className="btn primary sm" onClick={go} disabled={busy}>
        {busy ? __("Создаю…") : __("+ Создать форму заявки")}
      </button>
      <small className="muted">{__("Имя, телефон, e-mail и сообщение. Заявки будут в разделе «Заявки с сайта».")}</small>
      {err && <small className="err">{err}</small>}
    </div>
  );
}

/** Строка секции в списке: значок, вид, заголовок. */
export function sectionCaption(s: Section): { icon: string; label: string; title: string } {
  const d = sectionDef(s.type);
  return { icon: d?.icon ?? "□", label: d?.label ?? s.type, title: s.title || s.items?.[0]?.title || s.text?.slice(0, 50) || "" };
}

/** Новая секция с текстом-примером на языке админки. */
const newSectionIn = (type: SectionType) => newSection(type, (s) => __(s));
export { newSectionIn as newSection };
