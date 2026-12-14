import { CONTACT_ICON, type filledContacts } from "./contacts";

/** Значки соцсетей (подвал сайта, секция «Контакты»). */
export function Socials({ list }: { list: ReturnType<typeof filledContacts> }) {
  if (!list.length) return null;
  return (
    <div className="socials">
      {list.map((f) => (
        <a key={f.def.kind} href={f.href} target="_blank" rel="noopener" title={f.def.label} aria-label={f.def.label}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d={CONTACT_ICON[f.def.kind]} />
          </svg>
        </a>
      ))}
    </div>
  );
}
