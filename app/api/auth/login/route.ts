import { ROLES, signIn } from "@/core/auth";
import { clientIp, limiter } from "@/core/http/limit";
import { fail, json, readJson } from "../../_lib";

export const runtime = "nodejs";

/**
 * Защита от подбора пароля: считаются только неудачные попытки (в базе - общий счёт для всех процессов).
 *  - с одного адреса - не больше 10 за 15 минут;
 *  - на один e-mail - не больше 30 за 15 минут с любых адресов (адрес можно подменить).
 * Попытка занимается атомарно ДО проверки пароля: сотня одновременных запросов не проскочит лимит.
 * Удачный вход возвращает попытку e-mail и сбрасывает счётчик адреса. Блокировка временная - через 15 минут снова можно.
 */
const byIp = limiter("login-ip", 10, 15 * 60_000);
const byEmail = limiter("login-email", 30, 15 * 60_000);

export async function POST(req: Request) {
  const { email, password } = await readJson(req);
  const ip = clientIp(req);
  const mail = String(email ?? "").trim().toLowerCase();
  const ipFull = await byIp.take(ip);
  const mailFull = !ipFull && !!mail && (await byEmail.take(mail));
  if (ipFull || mailFull) {
    if (mailFull) await byIp.undo(ip); // попытка не состоялась
    const wait = Math.max(await byIp.retryAfter(ip), mail ? await byEmail.retryAfter(mail) : 0);
    const res = fail("Слишком много попыток. Подождите несколько минут.", 429);
    res.headers.set("retry-after", String(Math.max(1, wait)));
    return res;
  }
  const user = await signIn(mail, String(password ?? ""));
  if (!user) return fail("Неверный email или пароль", 401);
  await byIp.reset(ip);
  if (mail) await byEmail.undo(mail);
  if (!ROLES.includes(user.role)) return fail("Нет доступа к админке", 403);
  return json({ ok: true });
}
