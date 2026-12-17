import "server-only";
import { NextResponse } from "next/server";
import { canUseBlock, currentAdmin, currentStaff, type AuthUser } from "@/core/auth";
import { isInstalled } from "@/core/db/settings";
import { getBlock } from "@/core/registry";
import { serverFor } from "@/app/_blocks";
import type { BlockServer } from "@/core/registry/types";
import { JSON_MAX, readText } from "@/core/http/body";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
export const notFound = () => new NextResponse("Not Found", { status: 404 });

/**
 * JSON из запроса. Размер считается по полученным байтам (max, по умолчанию 2 МБ; чатам с ИИ -
 * больше, там вложения): больше - BodyTooLarge. Неверный JSON - пустой объект.
 */
export async function readJson(req: Request, max = JSON_MAX): Promise<Record<string, unknown>> {
  const text = await readText(req, max);
  try {
    const b = JSON.parse(text);
    return b && typeof b === "object" ? b : {};
  } catch {
    return {};
  }
}

/** Админ + система установлена. Иначе - готовый ответ с ошибкой. */
export async function guardAdmin(): Promise<NextResponse | null> {
  if (!(await isInstalled())) return fail("Система не установлена", 409);
  if (!(await currentAdmin())) return fail("Нужен вход администратора", 401);
  return null;
}

/** Действия блока, которые только читают данные (доступны наблюдателю). */
// preview - черновик для живого предпросмотра: лежит в памяти и в базу не пишется, поэтому
// наблюдатель тоже видит страницу и оформление справа (иначе там вечное «обновляю…»).
export const READ_ACTIONS = new Set(["spec", "list", "get", "counts", "ref_options", "backlinks", "totals", "section_blocks", "themes", "fonts", "schedule_get", "preview"]);

/**
 * Сотрудник с доступом к блоку. write - меняет данные (наблюдателю нельзя).
 * Возвращает пользователя или готовый ответ с ошибкой.
 */
export async function guardBlock(blockId: string, write: boolean): Promise<AuthUser | NextResponse> {
  if (!(await isInstalled())) return fail("Система не установлена", 409);
  const u = await currentStaff();
  if (!u) return fail("Нужен вход", 401);
  if (!canUseBlock(u, blockId, write)) return fail(write && u.role === "viewer" ? "У вас доступ только для просмотра" : "Нет доступа к этому блоку", 403);
  return u;
}

/** Любой вошедший сотрудник (write - не наблюдатель). */
export async function guardStaff(write: boolean): Promise<AuthUser | NextResponse> {
  if (!(await isInstalled())) return fail("Система не установлена", 409);
  const u = await currentStaff();
  if (!u) return fail("Нужен вход", 401);
  if (write && u.role === "viewer") return fail("У вас доступ только для просмотра", 403);
  return u;
}

/** Серверный модуль активного блока. */
export async function activeBlockServer(id: string): Promise<BlockServer | NextResponse> {
  const block = await getBlock(id);
  if (!block) return fail("Блок не найден", 404);
  if (block.status !== "active") return fail("Блок не активен", 409);
  const server = await serverFor(block);
  if (!server) return fail("У блока нет серверной части", 404);
  return server;
}
