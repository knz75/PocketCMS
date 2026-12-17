import { cookies } from "next/headers";
import { INSTALL_COOKIE, installCodeRequired, sameCode } from "@/core/system/install-code";
import { fail } from "../_lib";

/** Установщик без кода установки (рабочий режим) - 403. Код приходит cookie после шага «code». */
export async function installGate(): Promise<Response | null> {
  if (!installCodeRequired()) return null;
  if (sameCode((await cookies()).get(INSTALL_COOKIE)?.value)) return null;
  return fail("Нужен код установки", 403);
}
