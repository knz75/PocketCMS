import crypto from "node:crypto";

/**
 * Код установки. Пока CMS не установлена, установщик открыт любому, кто первым откроет адрес сайта, -
 * и тот стал бы владельцем. Поэтому в рабочем режиме (сборка, Docker, хостинг) установщик просит код,
 * который знает только хозяин сервера: CMS пишет его в лог при запуске. Локально (`npm run dev`) код не нужен.
 * Свой код можно задать переменной INSTALL_CODE (если логи хостинга не видны).
 */

const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // без 0/O и 1/I - чтобы не путать при вводе
export const INSTALL_COOKIE = "cms_install";
const g = globalThis as unknown as { __installCode?: string; __installTries?: Map<string, number[]> };

export const installCodeRequired = () => process.env.NODE_ENV === "production";

export function installCode(): string {
  const fixed = process.env.INSTALL_CODE?.trim();
  if (fixed) return fixed;
  if (!g.__installCode) {
    const b = crypto.randomBytes(10);
    const s = [...b].map((x) => ABC[x % ABC.length]).join("");
    g.__installCode = `${s.slice(0, 5)}-${s.slice(5)}`;
  }
  return g.__installCode;
}

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function sameCode(input: string | undefined | null): boolean {
  if (!input) return false;
  const a = Buffer.from(norm(input));
  const b = Buffer.from(norm(installCode()));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Строка для лога сервера: её ищет хозяин сайта. */
export function logInstallCode() {
  if (!installCodeRequired()) return;
  console.log(`\n[install] CMS ещё не установлена. Код установки: ${installCode()}\n[install] Install code: ${installCode()}\n`);
}

/** Не больше 10 неверных кодов за 15 минут с одного адреса (база ещё не подключена - считаем в памяти). */
export function tooManyTries(ip: string, failed = false): boolean {
  const tries = (g.__installTries ??= new Map());
  const now = Date.now();
  const list: number[] = (tries.get(ip) ?? []).filter((t: number) => now - t < 15 * 60_000);
  if (failed) list.push(now);
  tries.set(ip, list);
  return list.length >= 10;
}
