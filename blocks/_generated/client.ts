// АВТОГЕНЕРАЦИЯ scripts/gen-blocks.mjs - не править руками
"use client";
import { lazy, type ComponentType, type LazyExoticComponent } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const clientModules: Record<string, Record<string, LazyExoticComponent<ComponentType<any>>>> = {
  "pages": {
    "form": lazy(() => import("../pages/ui/form")),
    "list": lazy(() => import("../pages/ui/list")),
  },
  "payments": {
  },
  "products": {
    "form": lazy(() => import("../products/ui/form")),
    "list": lazy(() => import("../products/ui/list")),
    "master": lazy(() => import("../products/ui/master")),
  },
  "showcase": {
  },
  "theme": {
    "settings": lazy(() => import("../theme/ui/settings")),
  },
};
