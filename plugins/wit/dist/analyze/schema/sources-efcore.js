// The schema replay's EF Core reader (ARCH-35): migrations through the `migrations-dotnet` leaf (CODE-26)
// in EF's order by migration id (CODE-28), a namespace per migrations folder (where EF scaffolds one
// context's migrations), and entity models through `models-dotnet` (CODE-24), paired with EF migrations.
// Every C# file is kept: an entity a `DbSet` names may sit in a file that names nothing of EF.
                                                
import { readEfMigrations } from "../detectors/migrations-dotnet.js";
import { dotnetModels } from "../detectors/models-dotnet.js";
import { dirOf, modelOps, namespacesOf, orderPer,              push,                                               } from "./source-types.js";
                                           

function read(files              , work      )             {
  const r = readEfMigrations(files, { work });
  const ops = new Map                    ();
  const partly = new Map                  ();
  for (const { file, migration: _, ...o } of r.ops) push(ops, file, o            );
  for (const p of r.partly) push(partly, p.file, { path: p.file, what: p.call });
  const order = orderPer("efcore", files, dirOf, work);
  const ents = dotnetModels(files, { work });
  return {
    namespaces: namespacesOf("efcore", order, dirOf, ops, partly),
    models: ents.length ? [{ framework: "efcore", context: "", pair: { tools: ["efcore"] }, ops: modelOps(ents) }] : [],
  };
}

export const efcoreReader         = { id: "efcore", claims: (p) => p.endsWith(".cs"), keeps: () => true, read };
