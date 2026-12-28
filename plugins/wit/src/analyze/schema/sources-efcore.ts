// The schema replay's EF Core reader (ARCH-35): migrations through the `migrations-dotnet` leaf (CODE-26)
// in EF's order by migration id (CODE-28), a namespace per migrations folder (where EF scaffolds one
// context's migrations), and entity models through `models-dotnet` (CODE-24), paired with EF migrations.
// Every C# file is kept: an entity a `DbSet` names may sit in a file that names nothing of EF.
import type { Work } from "../code/tokenize.ts";
import { readEfMigrations } from "../detectors/migrations-dotnet.ts";
import { dotnetModels } from "../detectors/models-dotnet.ts";
import { dirOf, modelOps, namespacesOf, orderPer, type Partly, push, type Reader, type SourceFile, type SourceRead } from "./source-types.ts";
import type { SchemaOp } from "./state.ts";

function read(files: SourceFile[], work: Work): SourceRead {
  const r = readEfMigrations(files, { work });
  const ops = new Map<string, SchemaOp[]>();
  const partly = new Map<string, Partly[]>();
  for (const { file, migration: _, ...o } of r.ops) push(ops, file, o as SchemaOp);
  for (const p of r.partly) push(partly, p.file, { path: p.file, what: p.call });
  const order = orderPer("efcore", files, dirOf, work);
  const ents = dotnetModels(files, { work });
  return {
    namespaces: namespacesOf("efcore", order, dirOf, ops, partly),
    models: ents.length ? [{ framework: "efcore", context: "", pair: { tools: ["efcore"] }, ops: modelOps(ents) }] : [],
  };
}

export const efcoreReader: Reader = { id: "efcore", claims: (p) => p.endsWith(".cs"), keeps: () => true, read };
