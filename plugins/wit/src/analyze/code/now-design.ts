/**
 * Now's SOLID L and I flags (ARCH-30): the one join (design-proxies.ts) over every file's `solid` row in
 * `code_entities` (the L and I readers' own reads, written with the file's scan), as History runs it over the
 * reads its scan pass stored at a commit.
 */
import type { DatabaseSync } from "node:sqlite";
import { type DesignFlag, designFlags, type ProxyRead } from "../design-proxies.ts";

export function nowDesignFlags(db: DatabaseSync): DesignFlag[] {
  const rows = db.prepare("select path, attrs_json as a from code_entities where kind = 'solid' order by path").all() as { path: string; a: string }[];
  return designFlags(rows.map((r) => ({ path: r.path, ...(JSON.parse(r.a) as Pick<ProxyRead, "l" | "i">) })));
}
