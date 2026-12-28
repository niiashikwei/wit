/**
 * Now's schema notes (ARCH-35, ARCH-38): the schema replay's `partly` and `disagreement` rows in `code_entities`,
 * worded once (schema/notes.ts), as History's twin (`schemaNotesAt`, history/entity-read.ts) reads them from its
 * entity spans at a commit. Read only.
 */
import type { DatabaseSync } from "node:sqlite";
import { schemaNotesOf, schemaNoteWords } from "../schema/notes.ts";

/** The notes at HEAD: what the replay couldn't read, then where models and migrations disagree. */
export function nowSchemaNotes(db: DatabaseSync): string[] {
  const rows = db.prepare("select kind, attrs_json as attrs from code_entities where kind in ('partly', 'disagreement')").all() as { kind: string; attrs: string }[];
  return schemaNoteWords(schemaNotesOf(rows.map((r) => ({ kind: r.kind, attrs: JSON.parse(r.attrs) }))));
}
