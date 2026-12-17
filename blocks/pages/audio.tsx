"use client";
import { useRef, useState } from "react";

/**
 * Звук секции «Аудио». Кнопка: нажал - играет с начала, нажал ещё раз - стоп.
 * Звук грузится только по нажатию (preload="none"): страница не тянет мегабайты зря.
 */
export function AudioButton({ src, label }: { src: string; label?: string }) {
  const a = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const toggle = () => {
    const el = a.current;
    if (!el) return;
    if (el.paused) {
      el.currentTime = 0;
      el.play().catch(() => setOn(false));
    } else {
      el.pause();
    }
  };
  return (
    <>
      <button type="button" className={`site-btn lg audio-btn${on ? " on" : ""}`} aria-pressed={on} onClick={toggle}>
        <span className="audio-ico" aria-hidden="true">
          {on ? "■" : "▶"}
        </span>
        {label}
      </button>
      <audio ref={a} src={src} preload="none" onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={() => setOn(false)} />
    </>
  );
}

export function AudioPlayer({ src }: { src: string }) {
  return <audio className="audio-player" src={src} controls preload="none" />;
}
