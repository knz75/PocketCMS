// АВТОГЕНЕРАЦИЯ scripts/gen-blocks.mjs - не править руками
import "server-only";
import type { ServerModuleMap } from "@/core/registry/types";

export const serverModules: ServerModuleMap = {
  "pages": {
    server: () => import("../pages/server"),
    ui: {
      "page": () => import("../pages/ui/page"),
    },
  },
  "payments": {
    server: undefined,
    ui: {
    },
  },
  "products": {
    server: () => import("../products/server"),
    ui: {
    },
  },
  "showcase": {
    server: () => import("../showcase/server"),
    ui: {
      "main": () => import("../showcase/ui/main"),
      "product": () => import("../showcase/ui/product"),
    },
  },
  "theme": {
    server: () => import("../theme/server"),
    ui: {
      "layout": () => import("../theme/ui/layout"),
    },
  },
};
