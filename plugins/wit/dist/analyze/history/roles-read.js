/**
 * History's role layers (ARCH-39, CODE-29, CODE-30): each type's DDD role over a range, worked out per request from what
 * the scan pass stores per blob, so Layers by role in History equals Now's at HEAD. The pass reads a blob once at a
 * fixed path per key, so its reads can't depend on where a file sits; the path's part is applied here, per span of the
 * range's files, at that span's own path (a file moved into `repositories/` is a repository from the move):
 *
 * - the stored `roles` (base types and decorators) and `solid-l` reads count for nothing in test code (`inTestCode`),
 *   as Now's detectors give nothing there;
 * - the stored `roles-likely` read gets its path rule (`likelyRolesAt`), so convention roles stay "likely";
 * - and type-roles.ts's rule gives each type its role, wit.json's `"roles"` (`set`: the current config, at every
 *   commit of the range alike) over both, for the types the file declares (the L and I reads' names; the I read alone
 *   doesn't declare a memberless interface, which matters where the L types are dropped, as in test folders).
 *
 * Only a read stored under the span's own key counts (bytes once read at a `.js` path aren't a `.ts` file's), and only
 * a class language's file that isn't test code has types (`typedFile`). Each type is `<path>#<name>` by its file's
 * latest path in the range, its role and "likely" its latest span's, with its change in (A, C] over the spans holding it.
 * Read only.
 */
                                                
import { inTestCode } from "../code/path-words.js";
import {                 typedFile, typeRolesOf } from "../code/type-roles.js";
import {                  likelyRolesAt } from "../detectors/roles-likely.js";
import { DETECTORS, EMPTY_OUT } from "./detectors.js";
                                         
import { scanKey } from "./scans.js";
import { changeAt } from "./span-change.js";

                                                      
/** The stored reads a span's blob has under its key, by detector (an empty read isn't read). */
              
                                 
                              
                                            
                                                                                                            
  
                                                                                              

/** Each detector this reads (a file that has nothing for one stores its EMPTY_OUT, left out). */
const IDS                           = ["roles", "roles-likely", "solid-l", "solid-i"];
const NONE             = { http: false, decls: [] };
const versionOf = (id        ) => DETECTORS.find((d) => d.id === id) .version;

/** The range's typed types with their roles at C (see the header), by id. */
export function rolesOver(history              , { from: A, to: B, at: C }       , pathOf                                         , set                                  )           {
  const roles = new Map                                                                                                                                ();
  for (const s of spansOf(history, A, B)) {
    if (!typedFile(s.path)) continue;
    const test = inTestCode(s.path, { n: 0 });
    const { roles: found, "roles-likely": likely, "solid-l": l, "solid-i": i } = s.reads;
    const names = [...(test ? [] : l?.types ?? []), ...(i?.types.classes ?? []), ...(i?.types.interfaces.filter((x) => x.members.length) ?? [])].map((x) => x.name);
    const typed = typeRolesOf(s.path, names, { roles: test ? [] : found?.roles ?? [], likely: likelyRolesAt(s.path, likely ?? NONE) }, set);
    for (const [name, r] of typed) {
      const path = pathOf(s.lineage) ;
      const tid = `${path}#${name}`;
      const was = roles.get(tid) ?? roles.set(tid, { name, path, spans: [], role: r.role, likely: false }).get(tid) ;
      was.spans.push({ f: s.f, t: s.t, attrs: r.role });
      Object.assign(was, { role: r.role, likely: r.confidence === "likely" });
    }
  }
  return [...roles].map(([id, t])         => {
    const change = changeAt(t.spans, A, C);
    return { id, name: t.name, path: t.path, role: t.role, likely: t.likely, ...(change ? { change } : {}) };
  }).sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Each file span of (A, B] with a read for roles, in order, its reads those stored under its own path's key. */
function spansOf(history              , A        , B        )              {
  const which = IDS.map(() => "(d.detector_id = ? and d.detector_version = ? and d.payload != ?)").join(" or ");
  const rows = history
    .prepare(
      `select f.lineage, f.from_pos as f, f.to_pos as t, p.path, d.detector_id as id, d.path_class as key, d.payload
       from file_spans f join paths p on p.id = f.path_id join detector_out d on d.blob_id = f.blob_id
       where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) and (${which}) order by f.from_pos, f.lineage`,
    )
    .all(B, A, ...IDS.flatMap((id) => [id, versionOf(id), EMPTY_OUT[id] ]))                                                                                                                   ;
  const spans = new Map                   ();
  for (const r of rows) {
    if (r.key !== scanKey(r.path)) continue;
    const k = `${r.lineage}\0${r.f}`;
    const s = spans.get(k) ?? spans.set(k, { lineage: r.lineage, f: r.f, t: r.t, path: r.path, reads: {} }).get(k) ;
    (s.reads                           )[r.id] = JSON.parse(r.payload);
  }
  return [...spans.values()];
}
