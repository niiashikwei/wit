/** Spoils a closed store: one page overwritten in place, as a disk fault would leave it. */
import { readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** Overwrites the root page of `table`: the file still opens, and reading that table's rows fails. */
export function spoilPage(path: string, table: string): void {
  const db = new DatabaseSync(path);
  const { rootpage } = db.prepare("select rootpage from sqlite_master where type = 'table' and name = ?").get(table) as { rootpage: number };
  const { page_size } = db.prepare("pragma page_size").get() as { page_size: number };
  db.close();
  const bytes = readFileSync(path);
  bytes.fill(0xff, (rootpage - 1) * page_size, rootpage * page_size);
  writeFileSync(path, bytes);
}
