import { redirect } from "next/navigation";
import { currentAdmin } from "@/core/auth";
import { listUsers } from "@/core/auth/users";
import { listBlocks } from "@/core/registry";
import UsersManager from "./manager";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const me = await currentAdmin();
  if (!me) redirect("/admin");
  const blocks = (await listBlocks()).filter((b) => !b.manifest.stub).map((b) => ({ id: b.id, title: b.title }));
  return <UsersManager me={me.id} users={JSON.parse(JSON.stringify(await listUsers()))} blocks={blocks} />;
}
