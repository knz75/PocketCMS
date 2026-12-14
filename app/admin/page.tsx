import { syncRegistry } from "@/core/registry";
import { buildCanvas } from "@/core/canvas";
import { getSettings } from "@/core/db/settings";
import { loadLlmConfig } from "@/core/llm/config";
import { canUseBlock, currentStaff } from "@/core/auth";
import { redirect } from "next/navigation";
import AdminShell from "./shell";

export const dynamic = "force-dynamic";

export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : null);
  // Реестр синхронизируется с папкой /blocks: новый блок = новая папка с манифестом.
  const user = await currentStaff();
  if (!user) redirect("/login");
  const owner = user.role === "admin";
  const blocks = await syncRegistry();
  // На схеме - подключённые блоки (сотрудник видит только разрешённые); остальные лежат в каталоге.
  const { nodes, edges } = buildCanvas(blocks.filter((b) => b.status === "active" && canUseBlock(user, b.id, false)));
  const catalog = blocks
    .filter((b) => owner && b.status !== "active")
    .map((b) => ({
      id: b.id,
      title: b.title,
      description: b.manifest.description ?? "",
      stub: !!b.manifest.stub,
      requires: b.manifest.requires ?? [],
      declarative: b.kind === "declarative",
      version: b.manifest.version,
    }))
    .sort((a, b) => Number(a.stub) - Number(b.stub) || a.title.localeCompare(b.title));
  const settings = await getSettings();
  const llm = await loadLlmConfig();
  // ИИ выключен - на кубиках блоков, которые умеют ИИ, видно, что они работают только вручную.
  for (const n of nodes) n.aiOff = n.ai && llm.driver === "none";
  const hasOwnBlocks = blocks.some((b) => b.kind === "declarative");
  return (
    <AdminShell
      projectName={settings.project_name ?? "CMS"}
      nodes={nodes}
      edges={edges}
      catalog={catalog}
      role={user.role}
      hasOwnBlocks={hasOwnBlocks}
      openId={one("b")}
      view={one("view") === "schema" ? "schema" : "home"}
      addOpen={owner && one("add") === "1"}
    />
  );
}
