"use client";
import { useEffect } from "react";
import { __ } from "@/core/i18n/admin";

/**
 * Несохранённые изменения в открытой форме. Форма сообщает о них useUnsaved(dirty);
 * уход со страницы браузера спросит сам браузер, а переходы внутри админки (другая запись,
 * другой раздел) спрашивают leaveOk().
 */
let dirtyNow = false;

const onUnload = (e: BeforeUnloadEvent) => {
  if (!dirtyNow) return;
  e.preventDefault();
  e.returnValue = "";
};

export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    dirtyNow = dirty;
    if (!dirty) return;
    window.addEventListener("beforeunload", onUnload);
    return () => {
      dirtyNow = false;
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [dirty]);
}

/** Можно уходить: изменений нет или человек согласился их бросить. */
export function leaveOk(): boolean {
  if (!dirtyNow) return true;
  if (!confirm(__("Есть несохранённые изменения. Уйти без сохранения?"))) return false;
  dirtyNow = false;
  return true;
}
