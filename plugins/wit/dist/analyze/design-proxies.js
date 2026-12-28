/**
 * SOLID L and I as design evidence (ARCH-30, ARCH-33, ARCH-34): the one project-wide join Now and History run over
 * each file's stored read, the solid-l and solid-i readers' output (Now's `code_entities` row of kind `solid`,
 * History's `detector_out` at a commit), so both find the same flags from the same reads. Each flag is "likely"
 * (the proxies' gate), in the SOLID family, with its key, the file and line that declares it and the sentence that
 * says why. Pure.
 */
                                               
import { joinI,            } from "./detectors/solid-i.js";
import { joinL,            } from "./detectors/solid-l.js";

/** A file's stored reads at its real path: the L reader's types and the I reader's (null: not read). */
                                                                             
                                                
/** One design flag: its family, key (`Subtype.member`, `Implementer : Interface`), file, line and evidence sentence. */
                                                                                                            

/** The proxies' families, in the legend's order (SOLID's L, then I). */
export const PROXY_FAMILIES                         = ["solid-l", "solid-i"];

/** Names in words: "a", "a and b", "a, b and c". */
const list = (xs                   ) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Every L and I flag over a project's reads, by file, then family (L first), then the order each join gives. */
export function designFlags(reads                      , work       = { n: 0 })               {
  const l = joinL(reads.flatMap((r) => (r.l ? [{ path: r.path, types: r.l }] : [])), work).map((f)             => ({
    family: "solid-l", key: f.key, path: f.path, line: f.line,
    evidence: f.body === "refuses" ? `${f.key} refuses what its base ${f.base} implements` : `${f.key} is empty where its base ${f.base} implements it`,
  }));
  const i = joinI(reads.flatMap((r) => (r.i ? [{ path: r.path, types: r.i }] : [])), work).map((f)             => ({
    family: "solid-i", key: f.key, path: f.path, line: f.line,
    evidence: `${f.implementer} stubs ${list(f.stubbed)} of ${f.interface} while it implements ${list(f.real)}`,
  }));
  // L before I within a file, each in its join's order; files in path order.
  const byPath = new Map                      ();
  for (const f of [...l, ...i]) (byPath.get(f.path) ?? byPath.set(f.path, []).get(f.path) ).push(f);
  return [...byPath.keys()].sort().flatMap((p) => byPath.get(p) );
}
