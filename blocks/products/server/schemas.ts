import productSchemaJson from "../schema.json";
import masterSchemaJson from "../master.json";

export const productSchema = productSchemaJson as Record<string, unknown>;

/** master.json со вставленной schema.json вместо {"$ref": "schema.json"}. */
function resolveRefs(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(resolveRefs);
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (o.$ref === "schema.json") return productSchema;
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, resolveRefs(v)]));
  }
  return node;
}

export const masterSchema = resolveRefs(masterSchemaJson) as Record<string, unknown>;
