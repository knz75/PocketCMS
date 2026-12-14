"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Подписка витрины: опрашивает шину событий (только типы, на которые подписаны
 * блоки слота) и перерисовывает страницу без перезагрузки.
 */
export default function LiveSlot({ types, afterId }: { types: string[]; afterId: number }) {
  const router = useRouter();
  const last = useRef(afterId);

  useEffect(() => {
    last.current = Math.max(last.current, afterId);
  }, [afterId]);

  useEffect(() => {
    if (!types.length) return;
    let stop = false;
    const tick = async () => {
      if (stop || document.hidden) return;
      try {
        const res = await fetch(`/api/bus/since?after=${last.current}&types=${types.join(",")}`, { cache: "no-store" });
        const evs: { id: number }[] = await res.json();
        if (evs.length) {
          last.current = evs[evs.length - 1].id;
          router.refresh();
        }
      } catch {
        // сеть пропала - попробуем на следующем тике
      }
    };
    const t = setInterval(tick, 2000);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [types.join(","), router]);

  return null;
}
