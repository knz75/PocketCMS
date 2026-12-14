import { formatPrice } from "@/core/site/money";
export async function call<T = unknown>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export const action = <T = unknown>(blockId: string, name: string, body?: unknown) =>
  call<T>(`/api/blocks/${blockId}/action/${name}`, body ?? {});

export const money = (price: number, currency: string) => formatPrice(Number(price), currency);
