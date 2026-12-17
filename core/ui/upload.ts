"use client";

/**
 * Отправить файл формой и следить, сколько ушло. fetch не умеет показывать ход отправки,
 * поэтому XMLHttpRequest. onProgress - доля от 0 до 1; когда файл ушёл целиком,
 * сервер ещё работает (проверяет, распаковывает) - это видно по done = 1.
 * offline - текст ошибки, если связь оборвалась: у админки и у сайта свои языки (словари админки
 * в сайт не тянем).
 */
export function sendForm<T = Record<string, unknown>>(url: string, body: FormData, onProgress?: (done: number) => void, offline = "Нет связи с сервером"): Promise<{ ok: boolean; status: number; data: T }> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.responseType = "text";
    if (onProgress) x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.upload.onload = () => onProgress?.(1);
    x.onload = () => {
      let data = {} as T;
      try {
        data = JSON.parse(x.responseText || "{}");
      } catch {}
      resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, data });
    };
    x.onerror = () => reject(new Error(offline));
    x.ontimeout = () => reject(new Error(offline));
    x.send(body);
  });
}

/** Размер файла для людей: 950 КБ, 9.5 МБ. */
export function fileSize(n: number, tr: (s: string, v?: Record<string, unknown>) => string): string {
  return n < 1024 * 1024 ? tr("{0} КБ", { 0: Math.max(1, Math.round(n / 1024)) }) : tr("{0} МБ", { 0: (n / 1024 / 1024).toFixed(1) });
}
