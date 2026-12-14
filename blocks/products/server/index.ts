import type { BlockServer } from "@/core/registry/types";
import { apply } from "./apply";
import { master } from "./master";
import { actions } from "./actions";

const server: BlockServer = { master, apply, actions };
export default server;
