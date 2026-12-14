"use client";
import { __ } from "@/core/i18n/admin";
import { useState } from "react";
import { useRouter } from "next/navigation";

type Role = "admin" | "editor" | "viewer";
interface U {
  id: string;
  email: string;
  role: Role;
  blocks: string[] | null;
}
const ROLE_RU: Record<Role, string> = { admin: "Владелец - всё", editor: "Редактор - записи", viewer: "Просмотр - только смотрит" };

async function call(body: unknown) {
  const res = await fetch("/api/users", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(r.errors?.map((e: { message: string }) => e.message).join("; ") ?? r.error ?? __("Ошибка"));
  return r;
}

type Blk = { id: string; title: string };

function BlocksPick({ blocks, value, onChange }: { blocks: Blk[]; value: string[] | null; onChange: (v: string[] | null) => void }) {
  return (
    <div className="blocks-pick">
      <label className="check">
        <input type="checkbox" checked={value === null} onChange={(e) => onChange(e.target.checked ? null : [])} />{" "}{__("Все блоки")}
      </label>
      {value !== null &&
        blocks.map((b) => (
          <label key={b.id} className="check">
            <input type="checkbox" checked={value.includes(b.id)} onChange={(e) => onChange(e.target.checked ? [...value, b.id] : value.filter((x) => x !== b.id))} /> {b.title}
          </label>
        ))}
    </div>
  );
}

/** Сотрудники: кто входит в админку, с какой ролью и к каким блокам. */
export default function UsersManager({ me, users, blocks }: { me: string; users: U[]; blocks: Blk[] }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [nu, setNu] = useState<{ email: string; password: string; role: Role; blocks: string[] | null }>({ email: "", password: "", role: "editor", blocks: null });

  const run = async (body: unknown, msg: string) => {
    setErr(null);
    setOk(null);
    try {
      await call(body);
      setOk(msg);
      router.refresh();
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    }
  };

  return (
    <main className="install users-page">
      <h1>{__("Пользователи")}</h1>
      <p className="muted">
        {__("Владелец управляет всем. Редактор добавляет и меняет записи в разрешённых блоках (без настроек, ИИ и установки блоков). Просмотр - только смотрит. Пароль задаёте вы и передаёте человеку сами.")}
      </p>
      {err && <div className="err">{err}</div>}
      {ok && <div className="ok">{ok}</div>}
      <table className="users">
        <tbody>
          {users.map((u) => (
            <UserRowView key={u.id} u={u} me={u.id === me} run={run} blocks={blocks} />
          ))}
        </tbody>
      </table>
      <h2>{__("Добавить")}</h2>
      <form
        className="page-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run({ op: "add", ...nu }, __("Добавлен {0}. Передайте ему адрес админки, e-mail и пароль.", { 0: nu.email }))) setNu({ email: "", password: "", role: "editor", blocks: null });
        }}
      >
        <label className="field">
          <span>{__("E-mail (логин)")}</span>
          <input type="email" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} />
        </label>
        <label className="field">
          <span>{__("Пароль (не короче 10 символов)")}</span>
          <input type="text" autoComplete="new-password" value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} />
        </label>
        <label className="field">
          <span>{__("Роль")}</span>
          <select value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value as Role })}>
            {(Object.keys(ROLE_RU) as Role[]).map((r) => (
              <option key={r} value={r}>
                {__(ROLE_RU[r])}
              </option>
            ))}
          </select>
        </label>
        {nu.role !== "admin" && <BlocksPick blocks={blocks} value={nu.blocks} onChange={(v) => setNu({ ...nu, blocks: v })} />}
        <div className="btns">
          <button className="btn primary">{__("Добавить")}</button>
        </div>
      </form>
    </main>
  );
}

function UserRowView({
  u,
  me,
  run,
  blocks,
}: {
  u: U;
  me: boolean;
  run: (body: unknown, msg: string) => Promise<boolean>;
  blocks: Blk[];
}) {
  const [role, setRole] = useState<Role>(u.role);
  const [access, setAccess] = useState<string[] | null>(u.blocks);
  const [pw, setPw] = useState("");
  const changed = role !== u.role || JSON.stringify(access) !== JSON.stringify(u.blocks);
  return (
    <tr>
      <td>
        <b>{u.email}</b>
        {me && <small className="muted">{" "}{__("(вы)")}</small>}
      </td>
      <td>
        <select value={role} disabled={me} onChange={(e) => setRole(e.target.value as Role)}>
          {(Object.keys(ROLE_RU) as Role[]).map((r) => (
            <option key={r} value={r}>
              {__(ROLE_RU[r])}
            </option>
          ))}
        </select>
        {role !== "admin" && <BlocksPick blocks={blocks} value={access} onChange={setAccess} />}
        {changed && (
          <button className="btn sm primary" onClick={() => run({ op: "update", id: u.id, role, blocks: access }, __("Права {0} изменены", { 0: u.email }))}>
            {__("Сохранить права")}
          </button>
        )}
      </td>
      <td>
        <input type="text" placeholder={__("новый пароль")} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {pw && (
          <button className="btn sm" onClick={async () => (await run({ op: "update", id: u.id, password: pw }, __("Пароль {0} изменён", { 0: u.email }))) && setPw("")}>
            {__("Сменить")}
          </button>
        )}
      </td>
      <td>
        {!me && (
          <button className="btn sm danger" onClick={() => confirm(__("Удалить {0}?", { 0: u.email })) && run({ op: "delete", id: u.id }, __("{0} удалён", { 0: u.email }))}>
            {__("Удалить")}
          </button>
        )}
      </td>
    </tr>
  );
}
