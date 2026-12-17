import { localHref, siteLang } from "@/core/site/lang";
import { contactAction } from "@/core/site/i18n";
import type { ThemeLayoutProps } from "@/core/registry/types";
import { mediaUrl1 } from "@/core/media";
import { getPreview } from "@/core/preview";
import { BASE_CSS, resolveTokens, themeClasses, themeVars } from "../themes";
import { readConfig, type ThemeConfig } from "../server";
import { siteContacts } from "@/core/site/links";
import { CONTACT_ICON, contactDef, contactHref, contactText, filledContacts } from "@/core/site/contacts";
import { Socials } from "@/core/site/socials";

/** Рамка сайта: объявление, шапка (логотип, меню), содержимое страницы, подвал. */
export default async function ThemeLayout({ site: siteIn, menu, currentPath, config, preview, children }: ThemeLayoutProps) {
  // Предпросмотр из админки: несохранённые настройки по коду черновика.
  const site = siteIn;
  const draft = getPreview<ThemeConfig>("theme", preview.draft);
  const c: ThemeConfig = draft ?? readConfig(config);
  const t = resolveTokens(c.theme, c.tokens);
  const logo = await mediaUrl1(c.logo).catch(() => null);
  const [contacts, { t: tx }] = await Promise.all([siteContacts(), siteLang()]);
  const filled = filledContacts(contacts);
  const icon = (k: keyof typeof CONTACT_ICON) => (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d={CONTACT_ICON[k]} />
    </svg>
  );
  // Кнопка в шапке и кнопка в углу: «Позвонить», «Написать в WhatsApp»…
  const quick = (k: string | null | undefined) => {
    const def = k ? contactDef(k) : undefined;
    const href = def ? contactHref(def.kind, contacts.values[def.kind]) : null;
    return def && href ? { def, href, ext: /^https?:/.test(href) } : null;
  };
  const head = quick(c.contact_header);
  const float = quick(c.contact_float);
  const vars = Object.entries(themeVars(t))
    .map(([k, v]) => `${k}:${v}`)
    .join(";");
  // Главная - «/» или «/en» на другом языке: текущая, только если открыта она сама.
  const root = localHref("/");
  const isCur = (href: string) => (href === root ? currentPath === root : currentPath === href || currentPath.startsWith(href + "/"));
  const brand = (
    <a className="th-brand" href={root}>
      {logo && <img src={logo} alt="" />}
      <span>{site.name}</span>
    </a>
  );

  return (
    <div className={themeClasses(t)} style={{ position: "relative" }}>
      <style>{`.th{${vars}}${BASE_CSS}`}</style>
      {c.announcement && <div className="th-ann">{c.announcement}</div>}
      <header className="th-head">
        <div className="th-wrap th-head-in">
          {brand}
          {menu.length > 0 && (
            <>
              <input type="checkbox" id="th-burger" className="th-burger-in" aria-hidden />
              <label htmlFor="th-burger" className="th-burger" aria-label={tx.menu}>
                <span />
              </label>
              <nav className="th-nav">
                {menu.map((m) => (
                  <a key={m.href} href={m.href} className={isCur(m.href) ? "cur" : ""}>
                    {m.title}
                  </a>
                ))}
              </nav>
            </>
          )}
          {site.languages && (
            <nav className="th-langs" aria-label="Language">
              {site.languages.map((l) => (
                <a key={l.code} href={l.href} hrefLang={l.code} lang={l.code} title={l.name} className={l.current ? "cur" : ""} aria-current={l.current ? "true" : undefined}>
                  {l.code.toUpperCase()}
                </a>
              ))}
            </nav>
          )}
          {head && (
            <a className="th-cta" href={head.href} {...(head.ext ? { target: "_blank", rel: "noopener" } : {})}>
              {icon(head.def.kind)}
              <span>{head.def.kind === "phone" ? contacts.values.phone : contactAction(head.def, tx)}</span>
            </a>
          )}
        </div>
      </header>
      <main className="th-main">
        <div className="th-wrap">{children}</div>
      </main>
      <footer className="th-foot">
        <div className="th-wrap">
          <div className="th-foot-top">
            <div>
              {brand}
              {c.footer && <p className="th-foot-text">{c.footer}</p>}
              {filled.some((f) => !f.def.chat) && <Socials list={filled.filter((f) => !f.def.chat)} />}
            </div>
            {(filled.some((f) => f.def.chat) || contacts.address || contacts.hours) && (
              <div className="th-foot-contacts">
                {filled
                  .filter((f) => f.def.chat)
                  .map((f) => (
                    <a key={f.def.kind} href={f.href} {...(/^https?:/.test(f.href) ? { target: "_blank", rel: "noopener" } : {})}>
                      {icon(f.def.kind)}
                      {["phone", "email"].includes(f.def.kind) ? contactText(f.def.kind, f.value) : f.def.label}
                    </a>
                  ))}
                {contacts.address && <span>{contacts.address}</span>}
                {contacts.hours && <span>{contacts.hours}</span>}
              </div>
            )}
            {menu.length > 0 && (
              <nav>
                {menu.map((m) => (
                  <a key={m.href} href={m.href}>
                    {m.title}
                  </a>
                ))}
              </nav>
            )}
          </div>
          <div className="th-foot-copy">
            © {new Date().getFullYear()} {site.name}
          </div>
        </div>
      </footer>
      {float && (
        <a
          className="th-float"
          href={float.href}
          title={contactAction(float.def, tx)}
          aria-label={contactAction(float.def, tx)}
          style={{ background: float.def.color }}
          {...(float.ext ? { target: "_blank", rel: "noopener" } : {})}
        >
          {icon(float.def.kind)}
        </a>
      )}
    </div>
  );
}
