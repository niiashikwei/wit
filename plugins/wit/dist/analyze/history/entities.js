/**
 * Entities over time (QUAL-14, plan §5 "Entities over time"): what History keeps of each entity a
 * detector finds in a file, and its eid.
 *
 * - **The read.** A blob's detector output (`detector_out` payloads, the scan pass's to write) is read
 *   into one shape, `EntityRead`: endpoints (method, router-local template, handler name, the file-local
 *   router they are declared on), routers' own prefixes (`bases`), the routers the file exports, and its
 *   mounts (a child router at a prefix on a parent router: the child in the same file, or the router
 *   another file exports under the child's name, that file named by a module specifier relative to this
 *   one, as written, so the read never depends on the path the blob is at); CI jobs with their `needs`,
 *   Docker stages with the stage they are built `FROM`, compose services with their `depends_on`, and
 *   (2.15) Terraform resources by type and name.
 *   A payload that isn't JSON, a list or an item of the wrong shape is left out, never thrown on.
 * - **Eids** (§5): an endpoint is hash(method, router-local template, handler symbol lineage), so a
 *   handler renamed or moved to another file keeps it; one whose handler isn't a function of its file
 *   (inline, imported) is keyed by its file's lineage, router and handler name instead. A CI job, Docker
 *   stage (its name, else `#<ordinal>`) and compose service are hash(their file's lineage, key), and a
 *   Terraform resource hash(its file's lineage, type, name) (the plan's module directory has no lineage of
 *   its own: a resource moved to another file of its module reads as removed and added). Tables and
 *   columns are the schema replay's (`schema/state.ts`).
 * - **Attrs** hold what a change is read from, relations as eids (`?<name>` when the target is unknown):
 *   an endpoint's handler lineage and resolved paths, a job's needs, a stage's `FROM` stage, a service's
 *   dependencies. Pure: the file's symbols and its routers' paths come through lookups.
 */
import { routePath } from "../detectors/endpoints-python.js";
import { hashFid } from "./findings.js";

                                                                                                        
                                                                                               
                          
                            
                                              
                                              
                      
                                          
                                                         
                                                   
                                              
  
/** One entity as a span holds it: its kind, eid, owning file lineage (null: none, as a table's) and attrs as JSON. */
                                                                                           

/** A field: a string, a string or null (absent: null), a string defaulting to "" when absent, or a list of strings (absent: none). */
                                      
const SHAPES                                                     = {
  endpoints: { method: "s", template: "s", handler: "s?", router: "s=" },
  bases: { router: "s", prefix: "s" },
  exports: { name: "s", router: "s" },
  mounts: { parent: "s=", prefix: "s", child: "s", from: "s?" },
  jobs: { id: "s", needs: "s*" },
  stages: { name: "s?", from: "s?" },
  services: { key: "s", dependsOn: "s*" },
  resources: { type: "s", name: "s" },
};
const KINDS = Object.keys(SHAPES)                        ;
const isStr = (v         )              => typeof v === "string";
/** A field's value read by its kind; undefined when it has the wrong shape. */
const FIELDS                                         = {
  s: (v) => (isStr(v) ? v : undefined),
  "s?": (v) => (v === undefined || v === null ? null : isStr(v) ? v : undefined),
  "s=": (v) => (v === undefined ? "" : isStr(v) ? v : undefined),
  "s*": (v) => (v === undefined ? [] : Array.isArray(v) && v.every(isStr) ? [...v] : undefined),
};

/** An item read by its shape, or null when it isn't an object or a field has the wrong shape. */
function item(shape                       , v         )                                 {
  if (!v || typeof v !== "object") return null;
  const out                          = {};
  for (const [k, f] of Object.entries(shape)) {
    const x = FIELDS[f]((v                           )[k]);
    if (x === undefined) return null;
    out[k] = x;
  }
  return out;
}

const parse = (text        )          => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** A blob's detector payloads read and merged into one read; null when none holds a well-formed item. */
export function readOf(payloads          )                    {
  const out = Object.fromEntries(KINDS.map((k) => [k, []]))                                                  ;
  let any = false;
  for (const p of payloads) {
    const v = parse(p);
    if (!v || typeof v !== "object") continue;
    for (const k of KINDS) {
      const list = (v                           )[k];
      for (const x of Array.isArray(list) ? list : []) {
        const it = item(SHAPES[k], x);
        if (!it) continue;
        out[k].push(it);
        any = true;
      }
    }
  }
  return any ? (out                         ) : null;
}

/** An endpoint's eid: its method, router-local template and handler symbol lineage (or its fallback key, `f<file>:<router>:<handler>`). */
export const endpointEid = (method        , template        , handler                 ) => hashFid("endpoint", method, template, handler);
/** An Infra entity's file: History's lineage, Now's path (ARCH-41: Now keys by path, as its endpoints are). */
                               
export const jobEid = (file         , id        ) => hashFid("job", file, id);
export const stageEid = (file         , key        ) => hashFid("stage", file, key);
export const serviceEid = (file         , key        ) => hashFid("service", file, key);
export const resourceEid = (file         , type        , name        ) => hashFid("resource", file, type, name);

/** Each name as the eid `eidOf` gives the one `known` holds, else `?<name>`; sorted. */
const relations = (names          , known             , eidOf                          ) => names.map((n) => (known.has(n) ? eidOf(n) : `?${n}`)).sort();

/** What a kind's rows are worked out from: the file, its read, and lookups for its handlers and its routers' paths. */
                                                                                                                                     
const row = (file        , kind        , eid        , attrs                         )            => ({ kind, eid, owner: file, attrs: JSON.stringify(attrs) });

/** Endpoints: one entity per eid, with every resolved path of the routers it is declared on. */
function endpointRows({ file, read, handlerOf, pathsOf }         )              {
  const endpoints = new Map                                                                                          ();
  for (const e of read.endpoints) {
    const lineage = e.handler === null ? null : handlerOf(e.handler);
    const eid = endpointEid(e.method, e.template, lineage ?? `f${file}:${e.router}:${e.handler ?? ""}`);
    const x = endpoints.get(eid) ?? { method: e.method, template: e.template, handler: lineage, paths: new Set        () };
    for (const p of pathsOf(e.router)) x.paths.add(routePath([p, e.template]));
    endpoints.set(eid, x);
  }
  return [...endpoints].map(([eid, x]) => row(file, "endpoint", eid, { method: x.method, template: x.template, handler: x.handler, paths: [...x.paths].sort() }));
}

/** An Infra entity (ARCH-41) as both stores keep it: its kind, eid and attrs. */
                                                                                                                          
/** What a file's Infra entities are read from. */
                                                                                       

/** CI jobs, each with the jobs it needs. */
function jobs(file         , read           )                {
  const known = new Set(read.jobs.map((j) => j.id));
  return read.jobs.map((j) => ({ kind: "job", eid: jobEid(file, j.id), attrs: { id: j.id, needs: relations(j.needs, known, (n) => jobEid(file, n)) } }));
}

/**
 * Docker stages, a nameless one by its `#<ordinal>` (as its eid and the Dockerfile reader's key name it), each with the
 * earlier stage it is built `FROM`, if any: an image is never kept.
 */
function stages(file         , read           )                {
  const named = new Map                ();
  return read.stages.map((s, i) => {
    const key = s.name ?? `#${i}`;
    const eid = stageEid(file, key);
    const r              = { kind: "stage", eid, attrs: { name: key, from: (s.from !== null && named.get(s.from.toLowerCase())) || null } };
    if (s.name !== null) named.set(s.name.toLowerCase(), eid);
    return r;
  });
}

/** Compose services, each with the services it depends on. */
function services(file         , read           )                {
  const known = new Set(read.services.map((s) => s.key));
  return read.services.map((s) => ({ kind: "service", eid: serviceEid(file, s.key), attrs: { key: s.key, dependsOn: relations(s.dependsOn, known, (n) => serviceEid(file, n)) } }));
}

/** Terraform resources, by type and name. */
function resources(file         , read           )                {
  return read.resources.map((r) => ({ kind: "resource", eid: resourceEid(file, r.type, r.name), attrs: { type: r.type, name: r.name } }));
}

/** A file's Infra entities (ARCH-41), by its key (History's lineage, Now's path): jobs, stages, services, then resources. */
export function infraEntities(file         , read           )                {
  return [...jobs(file, read), ...stages(file, read), ...services(file, read), ...resources(file, read)];
}

/** One row of builders per kind, in the order a file's entities are given: endpoints, then Infra's. */
const KIND_ROWS                                    = [endpointRows, ({ file, read }) => infraEntities(file, read).map((e) => row(file, e.kind, e.eid, e.attrs))];

/**
 * The entities file `file` holds by its read: `handlerOf` gives the symbol lineage of a function of the
 * file by its handler name (null: none), `pathsOf` a router's resolved prefixes. One endpoint declared on
 * several routers is one entity with every resolved path.
 */
export function fileEntities(file        , read            , handlerOf                                 , pathsOf                              )              {
  return KIND_ROWS.flatMap((rows) => rows({ file, read, handlerOf, pathsOf }));
}
