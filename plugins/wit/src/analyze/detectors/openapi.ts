/**
 * OpenAPI operations (CODE-15): each operation of an OpenAPI 3 or Swagger 2 document, keyed
 * `<METHOD> <path template>`, read with the YAML-subset or JSON key reader. Pure, linear and never
 * throwing.
 *
 * - A document is OpenAPI when its root has `openapi: 3.*`, or Swagger when it has `swagger: 2.*`
 *   (`openapi` wins when both are there). Anything else, a fragment or a nested document included, has none.
 * - An operation is a method key of a path item under the root's `paths`, whose key starts with `/`,
 *   with a mapping as its value. So path-level `parameters`, `summary`, `servers` and `x-` extensions,
 *   3.1 `webhooks`, `components`, callbacks, examples and text are never operations. `trace` is an
 *   OpenAPI 3 method only.
 * - Swagger 2's `basePath` prefixes the path (without its trailing slashes); OpenAPI 3's `servers` don't.
 *   A `basePath` with `://`, `@`, `?` or `#` in it is malformed and prefixes nothing.
 * - Only the method and the route template are kept: never a server, a default, an example or a value.
 */
import type { Work } from "../code/tokenize.ts";
import { readJson, type Value } from "./openapi-json.ts";
import { readYaml } from "./openapi-yaml.ts";

export type Operation = { method: string; path: string; key: string };

const METHODS = new Set(["get", "put", "post", "delete", "options", "head", "patch", "trace"]);

/** The operations of a parsed document, in the order written. */
export function operationsOf(doc: Value): Operation[] {
  if (!(doc instanceof Map)) return [];
  const openapi = doc.get("openapi");
  const swagger = doc.get("swagger");
  const v3 = typeof openapi === "string" && openapi.startsWith("3");
  const v2 = !v3 && typeof swagger === "string" && swagger.startsWith("2");
  const paths = doc.get("paths");
  if (!(v3 || v2) || !(paths instanceof Map)) return [];
  const basePath = doc.get("basePath");
  // A basePath that is a URL or carries user info, a query or a fragment is malformed: no prefix, so a
  // credential written there is never kept.
  let base = v2 && typeof basePath === "string" && !/:\/\/|[@?#]/.test(basePath) ? basePath : "";
  let end = base.length;
  while (base[end - 1] === "/") end--;
  base = base.slice(0, end);
  if (base && !base.startsWith("/")) base = `/${base}`;
  const out: Operation[] = [];
  for (const [p, item] of paths) {
    if (!p.startsWith("/") || !(item instanceof Map)) continue;
    for (const [m, op] of item) {
      if (!METHODS.has(m) || (v2 && m === "trace") || !(op instanceof Map)) continue;
      const method = m.toUpperCase();
      const path = base + p;
      out.push({ method, path, key: `${method} ${path}` });
    }
  }
  return out;
}

/** The operations in a file's text: JSON when its name ends `.json`, YAML otherwise. */
export function openapiOperations(file: string, text: string, work: Work = { n: 0 }): Operation[] {
  return operationsOf(/\.json$/i.test(file) ? readJson(text, work) : readYaml(text, work));
}
