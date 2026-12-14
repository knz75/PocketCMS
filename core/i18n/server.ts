import "server-only";
import { cookies, headers } from "next/headers";
import { langFrom, LANG_COOKIE, setAdminLang, type AdminLang } from "./admin";

/** Язык админки для серверной части: cookie, иначе язык браузера. Ставит его и для __() на сервере. */
export async function serverAdminLang(): Promise<AdminLang> {
  const [c, h] = await Promise.all([cookies(), headers()]);
  const l = langFrom(c.get(LANG_COOKIE)?.value, h.get("accept-language"));
  setAdminLang(l);
  return l;
}
