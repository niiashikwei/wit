// Fixtures for the product adapters' tests: a tree of files, and a key-value SQLite database.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Every fixture folder made in this test process; all removed when it exits. */
const made: string[] = [];
process.once("exit", () => {
  for (const root of made) rmSync(root, { recursive: true, force: true });
});

/** Writes a tree of files under a fresh temp folder; values that aren't strings are written as JSON. */
export function fixture(files: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), "wit-products-"));
  made.push(root);
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}


/**
 * A SQLite database with one key-value table, the way VS Code and Cursor keep state.vscdb. A value
 * that is a string is stored as text; anything else as JSON in a BLOB.
 */
export function keyValueDatabase(path: string, table: string, rows: Record<string, unknown>) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`create table ${table} (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)`);
  const put = db.prepare(`insert into ${table} values (?, ?)`);
  for (const [key, value] of Object.entries(rows)) put.run(key, typeof value === "string" ? value : Buffer.from(JSON.stringify(value)));
  db.close();
}
