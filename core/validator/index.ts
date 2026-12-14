import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import type { FieldError } from "../registry/types";

const ajv = new Ajv({ allErrors: true, strict: false });
const cache = new WeakMap<object, ValidateFunction>();

function compile(schema: object): ValidateFunction {
  let fn = cache.get(schema);
  if (!fn) {
    const id = (schema as { $id?: string }).$id;
    fn = (id && ajv.getSchema(id)) || ajv.compile(schema);
    cache.set(schema, fn);
  }
  return fn;
}

function toField(e: ErrorObject): FieldError {
  let field = e.instancePath.replace(/^\//, "").split("/")[0] || "";
  if (!field && e.keyword === "required") field = String(e.params.missingProperty);
  if (!field && e.keyword === "additionalProperties") field = String(e.params.additionalProperty);
  return { field: field || "_", message: e.message ?? "invalid" };
}

/** Проверка данных по JSON-схеме. */
export function validate(schema: object, data: unknown): { ok: true } | { ok: false; errors: FieldError[] } {
  const fn = compile(schema);
  if (fn(data)) return { ok: true };
  return { ok: false, errors: (fn.errors ?? []).map(toField) };
}
