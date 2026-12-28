/**
 * Entities in Now (DATA-16, plan §5 "Entities in Now"): what codescan stores in the main store's
 * `code_entities`, from the detectors History runs, so Now and History read the same things at HEAD.
 *
 * - **Types** (`typeRows`, per file, written with its scan): each class or interface of the six class
 *   languages, with its bases and members (the L and I proxies' readers), the members that refuse, are
 *   empty or stub apart (`stubbed`), and its DDD role: from base types and decorators (`roles`, with their
 *   confidence), else "likely" from folder and name conventions (`roles-likely`), and over both the role
 *   `wit.json "roles"` sets by `<path>#<name>` or by name ("set"): type-roles.ts's rule, History's too. Test code has none. Eid `<path>#<name>`. Beside
 *   them, the file's `solid` row (eid `<path>#solid`): the L and I readers' reads as History's scan pass stores them,
 *   which `nowDesignFlags` (now-design.ts) joins across the project (ARCH-30).
 * - **Tables named** (`tableRows`, per file, written with its scan, ARCH-39): the tables a code file names in SQL in its
 *   strings (`table-refs.ts`), one row per file that names any, eid `<path>#tables`: an entity graph's last hop.
 * - **The project's endpoints and schema** (`nowEntities`, over the files they read at once): each code
 *   language row's (entity-languages.ts: Node's endpoints resolved through every mount across files, Python's
 *   through its apps and URLconfs, JVM's, .NET's and Go's per file), OpenAPI's operations (no handler); each keyed (method, resolved path,
 *   handler `<file>#<name>`), its row the handler's file. Tables and columns are the schema replay's at
 *   HEAD, every file a schema reader claims replayed at once, with History's eids and attrs (and its notes, `partly` and
 *   `disagreement`: note-rows.ts); they belong
 *   to no one file.
 * - **Infra** (2.15, ARCH-41): each workflow's jobs, Dockerfile's stages, compose file's services and Terraform file's
 *   resources, read by History's own readers (`INFRA`, `infraEntities`), so their attrs are History's; keyed by the
 *   file's path where History keys by its lineage, each its file's row.
 *
 * Names, methods, templates and types only (PRIV-9). Pure, linear and never throwing (each detector is).
 */
import { openapiOperations } from "../detectors/openapi.js";
import { roles } from "../detectors/roles.js";
import { rolesLikely } from "../detectors/roles-likely.js";
import { readTypes as iTypes } from "../detectors/solid-i.js";
import { readTypes as lTypes } from "../detectors/solid-l.js";
import { INFRA } from "../history/detectors.js";
import { infraEntities, readOf } from "../history/entities.js";
import { hashFid } from "../history/findings.js";
import { schemaNoteRows } from "../schema/note-rows.js";
import { replaySchema } from "../schema/replay.js";
import { READERS } from "../schema/sources.js";
import {                ENTITY_LANGUAGES } from "./entity-languages.js";
import { languageOf } from "./languages.js";
import { tableRefs } from "./table-refs.js";
                                          
import { typedFile, typeRolesOf } from "./type-roles.js";
import { pathClassOf } from "./universe.js";

/** One row of `code_entities`: its kind, eid, the file it belongs to (null: none) and its attrs. */
                                                                                                           

                                                                                                                                                                           

/** A file's types, each with its role, bases and members (see the header); none outside the class languages or in test code. */
export function typeRows(path        , text        , set                        , work       = { n: 0 })              {
  if (!typedFile(path)) return [];
  const types = new Map                ();
  const at = (name        , kind        , line        )         => {
    const x = types.get(name) ?? { name, kind, line, bases: new Set        (), members: new Set        (), stubbed: new Set        (), role: null, confidence: null };
    types.set(name, x);
    return x;
  };
  const l = lTypes(path, text, work);
  for (const t of l) {
    const x = at(t.name, t.kind, t.line);
    for (const b of t.bases) x.bases.add(b);
    for (const m of t.members) {
      x.members.add(m.name);
      if (m.body === "refuses" || m.body === "empty") x.stubbed.add(m.name);
    }
  }
  const read = iTypes(path, text, work);
  for (const c of read.classes) {
    const x = at(c.name, "class", c.line);
    for (const b of c.bases) x.bases.add(b.name);
    for (const m of c.members) {
      x.members.add(m.name);
      if (m.body === "stub") x.stubbed.add(m.name);
    }
  }
  for (const f of read.interfaces) for (const m of f.members) at(f.name, "interface", 0).members.add(m);
  const found = { roles: roles(path, text, work), likely: rolesLikely(path, text, work) };
  for (const r of [...found.roles, ...found.likely]) at(r.symbol, r.kind, r.line);
  for (const [name, r] of typeRolesOf(path, types.keys(), found, set)) Object.assign(types.get(name) , r);
  const sorted = (s             ) => [...s].sort();
  const rows              = [...types.values()].map((x) => ({
    kind: "type",
    eid: `${path}#${x.name}`,
    path,
    attrs: { name: x.name, kind: x.kind, line: x.line, role: x.role, confidence: x.confidence, bases: sorted(x.bases), members: sorted(x.members), stubbed: sorted(x.stubbed) },
  }));
  // The L and I readers' own reads, as History's scan pass stores them: the one join over them is Now's flags.
  if (types.size) rows.push({ kind: "solid", eid: `${path}#solid`, path, attrs: { l, i: read } });
  return rows;
}


/** The kinds of row a file's own scan writes (and its removal drops); every other kind is the project's, read at once. */
export const FILE_KINDS = ["type", "solid", "tables"]         ;

/** A code file's tables named in SQL in its strings, as one row; none when it names none (see the header). */
export function tableRows(path        , text        , work       = { n: 0 })              {
  const tables = tableRefs(path, text, work);
  return tables.length ? [{ kind: "tables", eid: `${path}#tables`, path, attrs: { tables } }] : [];
}

/** The project's endpoints, tables, columns and Infra entities from the files they read, at once (see the header); each eid once, in order. */
export function nowEntities(files                                  , work       = { n: 0 })              {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : 1));
  const out = new Map                   ();
  const endpoint = (e          , file        , source        ) => {
    const eid = hashFid("endpoint", e.method, e.path, `${file}#${e.handler ?? ""}`);
    out.set(`endpoint\0${eid}`, { kind: "endpoint", eid, path: file, attrs: { method: e.method, route: e.path, handler: e.handler, file, source } });
  };
  // Each language row over its files at once (TypeScript's and JavaScript's one row, so one resolution).
  for (const l of new Set(Object.values(ENTITY_LANGUAGES))) {
    for (const e of l.project(sorted.filter((f) => ENTITY_LANGUAGES[languageOf(f.path) ?? ""] === l), work)) endpoint(e, e.file, "code");
  }
  for (const f of sorted) {
    if (pathClassOf(f.path)?.name === "openapi") for (const o of openapiOperations(f.path, f.text, work)) endpoint({ ...o, handler: null }, f.path, "openapi");
  }
  for (const f of sorted) {
    const reader = INFRA[`class:${pathClassOf(f.path)?.name}`];
    const read = reader && readOf([JSON.stringify(reader(f.text, work))]);
    for (const e of read ? infraEntities(f.path, read) : []) out.set(`${e.kind}\0${e.eid}`, { ...e, path: f.path });
  }
  const changes = sorted.filter((f) => READERS.some((r) => r.claims(f.path))).map((f) => ({ path: f.path, text: f.text }));
  const { steps, entities } = replaySchema([{ pos: 0, changes }], { work });
  for (const e of entities) out.set(`${e.kind}\0${e.eid}`, { kind: e.kind, eid: e.eid, path: null, attrs: { key: e.key, ...e.attrs } });
  // The replay's notes (what it couldn't read, where models and migrations disagree), as History keeps them.
  for (const n of steps.flatMap((x) => schemaNoteRows(x))) out.set(`${n.kind}\0${n.eid}`, { kind: n.kind, eid: n.eid, path: null, attrs: n.attrs });
  return [...out.values()];
}
