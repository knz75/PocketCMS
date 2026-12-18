"use client";
import { __ } from "@/core/i18n/admin";
import { LangSwitch } from "@/core/i18n/provider";
import Link from "next/link";
import { leaveOk } from "@/core/ui/unsaved";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";

export interface NavItem {
  href: string;
  title: string;
  key: string;
}
export interface NavGroup {
  title: string;
  items: NavItem[];
  add?: { href: string; title: string };
}

export default function Sidebar({ site, groups, email, role, canRename }: { site: string; groups: NavGroup[]; email: string; role: string; canRename?: boolean }) {
  const path = usePathname();
  const q = useSearchParams();
  const [open, setOpen] = useState(false);
  const cur = q.get("b") ?? (q.get("view") === "schema" ? "schema" : q.get("add") ? "add" : path === "/admin" ? "home" : path.split("/")[2]);
  return (
    <aside className={`adm-side ${open ? "open" : ""}`}>
      <div className="adm-brand">
        <span className="adm-logo">{site.slice(0, 1).toUpperCase()}</span>
        <span className="adm-site">
          {canRename ? (
            <Link href="/admin/site" className="adm-site-name" title={__("Изменить название сайта")} onClick={(e) => !leaveOk() && e.preventDefault()}>
              <b>{site}</b> <i>✎</i>
            </Link>
          ) : (
            <b>{site}</b>
          )}
          <a href="/" target="_blank">
            {__("Открыть сайт ↗")}
          </a>
        </span>
        <button type="button" className="adm-burger" onClick={() => setOpen(!open)} aria-label={__("Меню")}>
          ☰
        </button>
      </div>
      <nav onClick={() => setOpen(false)}>
        {groups.map((g, i) => (
          <div key={i} className="adm-group">
            {g.title && <div className="adm-group-h">{g.title}</div>}
            {g.items.map((it) => (
              <Link key={it.key + it.href} href={it.href} className={cur === it.key ? "cur" : ""} onClick={(e) => !leaveOk() && e.preventDefault()}>
                {it.title}
              </Link>
            ))}
            {g.add && (
              <Link href={g.add.href} className="adm-add" onClick={(e) => !leaveOk() && e.preventDefault()}>
                {g.add.title}
              </Link>
            )}
          </div>
        ))}
      </nav>
      <div className="adm-user">
        <span title={email}>
          {email}
          <small>{role === "admin" ? __("владелец") : role === "editor" ? __("редактор") : __("просмотр")}</small>
        </span>
        <button
          type="button"
          className="btn sm"
          onClick={async () => {
            await fetch("/api/auth/logout", { method: "POST" });
            window.location.href = "/login";
          }}
        >
          {__("Выйти")}
        </button>
      </div>
      <LangSwitch />
    </aside>
  );
}
