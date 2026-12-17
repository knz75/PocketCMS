"use client";
import { useEffect, useRef, useState } from "react";
import { __ } from "@/core/i18n/admin";

/**
 * Живой предпросмотр сайта в админке (оформление, страница).
 * Сайт рисуется в настоящую ширину (компьютер 1280 / телефон 390) и уменьшается под окно.
 * При обновлении черновика страница перезагружается с тем же местом прокрутки.
 */
export default function LivePreview({
  url,
  onMessage,
  frameRef,
  toolbar,
}: {
  url: string | null;
  /** сообщения из страницы предпросмотра (клик по секции) */
  onMessage?: (data: unknown) => void;
  frameRef?: React.RefObject<HTMLIFrameElement | null>;
  toolbar?: React.ReactNode;
}) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const box = useRef<HTMLDivElement>(null);
  const own = useRef<HTMLIFrameElement>(null);
  const frame = frameRef ?? own;
  const [size, setSize] = useState({ w: 800, h: 600 });
  const scroll = useRef(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!onMessage) return;
    const h = (e: MessageEvent) => e.source === frame.current?.contentWindow && onMessage(e.data);
    window.addEventListener("message", h);
    return () => window.removeEventListener("message", h);
  }, [onMessage, frame]);

  // Перед перезагрузкой запоминаем прокрутку.
  useEffect(() => {
    try {
      scroll.current = frame.current?.contentWindow?.scrollY ?? scroll.current;
    } catch {}
    setLoading(true);
  }, [url, frame]);

  const W = device === "desktop" ? 1280 : 390;
  const k = Math.min(1, (size.w - (device === "mobile" ? 40 : 0)) / W);
  const H = size.h / k;

  return (
    <div className="lp">
      <div className="lp-bar">
        <div className="seg">
          <button type="button" className={device === "desktop" ? "on" : ""} onClick={() => setDevice("desktop")}>
            {__("Компьютер")}
          </button>
          <button type="button" className={device === "mobile" ? "on" : ""} onClick={() => setDevice("mobile")}>
            {__("Телефон")}
          </button>
        </div>
        {loading && <span className="muted small">{__("обновляю…")}</span>}
        <span className="spacer" />
        {toolbar}
      </div>
      <div ref={box} className={`lp-box ${device}`}>
        {url && (
          <iframe
            ref={frame}
            src={url}
            title={__("Предпросмотр")}
            style={{ width: W, height: H, transform: `scale(${k})`, left: device === "mobile" ? (size.w - W * k) / 2 : 0 }}
            onLoad={() => {
              setLoading(false);
              try {
                frame.current?.contentWindow?.scrollTo(0, scroll.current);
              } catch {}
            }}
          />
        )}
      </div>
    </div>
  );
}
