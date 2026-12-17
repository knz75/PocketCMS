import { revalidatePath } from "next/cache";
import { sql } from "@/core/db/pg";
import type { BlockServer, BusEvent } from "@/core/registry/types";
import { siteLang } from "@/core/site/lang";
import { trProducts } from "@/core/translate";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Витрина подписана на события товаров (manifest.subscribes):
// сбрасываем кэш страниц сайта, открытые вкладки обновятся по подписке на клиенте.
const refresh = async (ev: BusEvent) => {
  try {
    revalidatePath("/", "layout");
  } catch {
    // вне контекста запроса - не страшно, сайт динамический
  }
  void ev;
};

const server: BlockServer = {
  handlers: {
    "product.created": refresh,
    "product.updated": refresh,
    "product.deleted": refresh,
  },

  /**
   * /catalog - все опубликованные товары, /catalog/<id> - страница товара.
   * Главную (/) берёт на себя, только если её не занял блок с меньшим manifest.routes (например, «Страницы»).
   */
  async route(path) {
    if (path.length === 0) return { title: (await siteLang()).t.catalog, component: "main" };
    if (path[0] !== "catalog") return null;
    if (path.length === 1) return { title: (await siteLang()).t.catalog, component: "main" };
    if (path.length === 2 && UUID.test(path[1])) {
      const [p] = await sql()`select name from products where id = ${path[1]} and status = 'published'`;
      if (!p) return null;
      const [t] = await trProducts([{ id: path[1], name: p.name as string }]);
      return { title: t.name, component: "product", props: { id: path[1] } };
    }
    return null;
  },

  async menu() {
    return [{ title: (await siteLang()).t.catalog, href: "/catalog", order: 5 }];
  },
};
export default server;
