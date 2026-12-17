/**
 * Тело запроса с пределом по фактически полученным байтам. Заголовку Content-Length не верим:
 * его может не быть (передача частями) или он может врать - поток обрывается, как только
 * пришло больше max. Для всех мест, где сервер принимает файлы или текст от клиента.
 */
export class BodyTooLarge extends Error {
  constructor() {
    super("Слишком большой запрос");
  }
}

export async function readBody(req: Request, max: number): Promise<Buffer> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) throw new BodyTooLarge();
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  let chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) throw new BodyTooLarge();
      chunks.push(value);
    }
  } catch (e) {
    // Предел превышен или клиент оборвал соединение: остановить поток и отпустить уже прочитанное.
    chunks = [];
    await reader.cancel().catch(() => {});
    throw e;
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export async function readText(req: Request, max: number): Promise<string> {
  return (await readBody(req, max)).toString("utf8");
}

/** multipart/form-data или x-www-form-urlencoded с пределом размера. Неверная форма - null. */
export async function readForm(req: Request, max: number): Promise<FormData | null> {
  const buf = await readBody(req, max);
  try {
    return await new Response(new Uint8Array(buf), { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
  } catch {
    return null;
  }
}

/** Предел для обычных JSON-запросов админки и сайта. */
export const JSON_MAX = 2 * 1024 * 1024;
/** Для чатов с ИИ, где во вложениях до 5 файлов по 10 МБ (base64). */
export const JSON_MAX_ATTACH = 72 * 1024 * 1024;
