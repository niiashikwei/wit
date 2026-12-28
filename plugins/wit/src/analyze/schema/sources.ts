// The schema replay's readers (ARCH-35, plan §5 Detectors › Schema replay), one row per family of files:
// each claims its paths, keeps the texts that can matter and reads every kept file of the project at
// once (Django's tables, EF's partial classes and Liquibase's includes are project-wide). A new tool is a
// new row; the replay re-reads only the rows a commit's changes touch.
import type { Work } from "../code/tokenize.ts";
import { ordinal, type Reader, type SourceFile, type SourceRead } from "./source-types.ts";
import { efcoreReader } from "./sources-efcore.ts";
import { jvmReader, nodeReader } from "./sources-models.ts";
import { pythonReader } from "./sources-python.ts";
import { sqlReader } from "./sources-sql.ts";

export const READERS: readonly Reader[] = [pythonReader, sqlReader, efcoreReader, jvmReader, nodeReader];

/** Every reader's read of the files it claims and keeps (in path order), in the table's order. */
export function readSchemaSources(files: SourceFile[], work: Work = { n: 0 }): SourceRead {
  const out: SourceRead = { namespaces: [], models: [] };
  const sorted = [...files].sort((a, b) => ordinal(a.path, b.path));
  for (const r of READERS) {
    const mine = sorted.filter((f) => r.claims(f.path) && r.keeps(f.text));
    if (!mine.length) continue;
    const got = r.read(mine, work);
    out.namespaces.push(...got.namespaces);
    out.models.push(...got.models);
  }
  return out;
}
