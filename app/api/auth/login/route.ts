import { ROLES, signIn } from "@/core/auth";
import { clientIp, limiter } from "@/core/http/limit";
import { fail, json, readJson } from "../../_lib";

export const runtime = "nodejs";

/**
 * Защита от подбора пароля: считаются только неудачные попытки.
 *  - с одного адреса - не больше 10 за 15 минут;
 *  - на один e-mail - не больше 30 за 15 минут с любых адресов (адрес можно подменить).
 * Удачный вход сбрасывает счётчик адреса. Блокировка временная - через 15 минут снова можно.
 */
const byIp = limiter("login-ip", 10, 15 * 60_000);
const byEmail = limiter("login-email", 30, 15 * 60_000);

export async function POST(req: Request) {
  const { email, password } = await readJson(req);
  const ip = clientIp(req);
  const mail = String(email ?? "").trim().toLowerCase();
  if (byIp.blocked(ip) || (mail && byEmail.blocked(mail))) {
    const wait = Math.max(byIp.retryAfter(ip), mail ? byEmail.retryAfter(mail) : 0);
    const res = fail("Слишком много попыток. Подождите несколько минут.", 429);
    res.headers.set("retry-after", String(wait));
    return res;
  }
  const user = await signIn(mail, String(password ?? ""));
  if (!user) {
    byIp.hit(ip);
    if (mail) byEmail.hit(mail);
    return fail("Неверный email или пароль", 401);
  }
  byIp.reset(ip);
  if (!ROLES.includes(user.role)) return fail("Нет доступа к админке", 403);
  return json({ ok: true });
}
