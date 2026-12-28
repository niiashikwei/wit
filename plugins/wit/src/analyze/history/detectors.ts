/**
 * History's detectors in the scan pass (DATA-16, plan §5 "How they run"): which detectors read a blob,
 * by its scan key, and what each stores in `detector_out`, one row per (blob, detector, version, key).
 *
 * - **Content-addressed.** A detector's output is a function of the blob's bytes and its scan key alone,
 *   so a blob any number of paths share is read once. Each detector reads the text at a fixed path for
 *   the key (`x.ts`, `openapi.json`, …): rules that depend on where a file sits (test folders, a router
 *   file's place) are the fold's, which knows the path at each commit. The Node reader resolves an
 *   imported router against its file's folder, so it reads at a fixed deep folder and the specifier is
 *   given back as written (`../lib/users`), router names local to the file (`r`, not `<path>#r`), as
 *   the fold's read (`EntityRead`) takes them.
 * - **What each stores** (PRIV-9: names, methods, route templates and types, never a value):
 *   `endpoints` the fold's endpoints, bases, exports and mounts (Express, Fastify, Hono, Koa, NestJS with
 *   their mounts; FastAPI, Flask, Django, Spring, ASP.NET, gin and net/http resolved within the file, on
 *   the file's one router ""; OpenAPI's operations, with no handler); `roles` the DDD roles from base types
 *   and decorators; `roles-likely` CODE-30's content read (`readLikely`: the types that could play a role and
 *   whether the file uses an HTTP client), whose path rule (`likelyRolesAt`) is applied per request at each file's
 *   real path (graph-read.ts); `solid-l` and `solid-i` each type's bases and members with their bodies' kinds, which
 *   the L and I proxies join across files; `schema` which schema readers keep the text (ARCH-35's replay
 *   reads the texts it keeps, so the filler reads no other); `tables` the tables a code file names in SQL in
 *   its strings (ARCH-39: an entity graph's last hop, read per blob of the files at a commit); `infra` (2.15) a
 *   workflow's jobs with their `needs`, a Dockerfile's stages with the earlier stage each is built `FROM`, a
 *   compose file's services with their `depends_on` and a Terraform file's resources by type and name.
 * - **The budget.** Run inside `sharingLex`, after the scanner, the detectors read its tokens rather than
 *   lex again: their work stays within 1.3× `scanSource`'s (`work.n`).
 *
 * A detector's version is raised when its output changes: only the blobs of its keys are read again.
 * Pure, linear and never throwing (each detector is).
 */
import type { Work } from "../code/tokenize.ts";
import { ENTITY_LANGUAGES, type FileRead, flat } from "../code/entity-languages.ts";
import { actionsJobs } from "../detectors/actions.ts";
import { composeServices } from "../detectors/compose.ts";
import { readDockerfile } from "../detectors/dockerfile.ts";
import { openapiOperations } from "../detectors/openapi.ts";
import { readTerraformFile } from "../detectors/terraform.ts";
import { roles } from "../detectors/roles.ts";
import { readLikely } from "../detectors/roles-likely.ts";
import { readTypes as iTypes } from "../detectors/solid-i.ts";
import { readTypes as lTypes } from "../detectors/solid-l.ts";
import { READERS } from "../schema/sources.ts";
import { tableRefs } from "../code/table-refs.ts";

/** One detector: its id, version, the scan keys it reads, and its output for a key's text. */
export type Detector = { id: string; version: number; keys: ReadonlySet<string>; read: (key: string, text: string, work: Work) => unknown };
/** A detector's output for one blob, as `detector_out` holds it. */
export type DetectorOut = { id: string; version: number; payload: string };

/** The scan pass's version: raised with the scanner's output (HISTORY_SCAN_VERSION in scans.ts, which re-exports it). */
export const HISTORY_SCAN_VERSION = 5;

const CODE = ["typescript", "javascript", "python", "java", "kotlin", "csharp"];
const OPENAPI = ["class:openapi", "class:openapi:json"];
/** The path-class keys of 2.14's readers (scans.ts gives them): the schema readers claim files of each. */
const CLASSES = [...OPENAPI, "class:sql", "class:prisma", "class:migrations", "class:liquibase", "class:drizzle"];

/** The path each key's text is read at. */
const AT: Record<string, string> = {
  typescript: "x.ts", javascript: "x.js", python: "x.py", java: "X.java", kotlin: "x.kt", csharp: "x.cs", go: "x.go",
  "class:openapi": "openapi.yaml", "class:openapi:json": "openapi.json",
};

/** Each key's endpoint reader: each code language's row's (entity-languages.ts) at the key's path, and OpenAPI's operations. */
const ENDPOINTS: Record<string, (key: string, text: string, work: Work) => FileRead> = {
  ...Object.fromEntries(Object.entries(ENTITY_LANGUAGES).map(([key, l]) => [key, (_: string, text: string, work: Work) => l.file(AT[key]!, text, work)])),
  "class:openapi": (key, text, work) => flat(openapiOperations(AT[key]!, text, work).map((o) => ({ ...o, handler: null }))),
  "class:openapi:json": (key, text, work) => flat(openapiOperations(AT[key]!, text, work).map((o) => ({ ...o, handler: null }))),
};

/** Each Infra class's reader (2.15), as the fold's read (`EntityRead`) takes it: ids, names and edges only. Now reads its files through them too. */
export const INFRA: Record<string, (text: string, work: Work) => unknown> = {
  "class:workflows": (text, work) => ({ jobs: actionsJobs(text, work).map((j) => ({ id: j.id, needs: j.needs })) }),
  "class:dockerfile": (text, work) => {
    const { stages } = readDockerfile(text, { work });
    return { stages: stages.map((s) => ({ name: s.name, from: s.from === null ? null : stages[s.from]!.name })) };
  },
  "class:compose": (text, work) => ({ services: composeServices(text, work).map((s) => ({ key: s.key, dependsOn: s.dependsOn })) }),
  "class:terraform": (text, work) => ({ resources: readTerraformFile(text, { work }).resources.map((r) => ({ type: r.type, name: r.name })) }),
};

/** Every detector the scan pass runs, in the order their rows are written. */
export const DETECTORS: readonly Detector[] = [
  { id: "endpoints", version: 1, keys: new Set(Object.keys(ENDPOINTS)), read: (key, text, work) => ENDPOINTS[key]!(key, text, work) },
  {
    id: "roles",
    version: 1,
    keys: new Set(CODE),
    read: (key, text, work) => ({ roles: roles(AT[key]!, text, work).map((r) => ({ role: r.role, symbol: r.symbol, kind: r.kind, confidence: r.confidence, signal: r.signal })) }),
  },
  { id: "roles-likely", version: 1, keys: new Set(CODE), read: (key, text, work) => readLikely(AT[key]!, text, work) },
  { id: "solid-l", version: 1, keys: new Set(CODE), read: (key, text, work) => ({ types: lTypes(AT[key]!, text, work) }) },
  { id: "solid-i", version: 1, keys: new Set(CODE), read: (key, text, work) => ({ types: iTypes(AT[key]!, text, work) }) },
  { id: "tables", version: 1, keys: new Set([...CODE, "go"]), read: (key, text, work) => ({ tables: tableRefs(AT[key]!, text, work) }) },
  {
    id: "schema",
    version: 1,
    keys: new Set([...CODE, ...CLASSES]),
    read: (_, text, work) => {
      work.n += READERS.length;
      return { keeps: READERS.filter((r) => r.keeps(text)).map((r) => r.id) };
    },
  },
  { id: "infra", version: 1, keys: new Set(Object.keys(INFRA)), read: (key, text, work) => INFRA[key]!(text, work) },
];

/**
 * Each detector's payload for a text with nothing in it, by id: what it stores for a file that has nothing for it, the
 * same under every key it reads. History's readers leave these rows out in SQL, so a payload's shape lives here alone.
 * A detector whose empty payload depends on the key (2.15's infra names its class's entities: `{"jobs":[]}` for a
 * workflow, `{"stages":[]}` for a Dockerfile) has none here, since no one string leaves its rows out.
 */
export const EMPTY_OUT: Readonly<Record<string, string>> = Object.fromEntries(
  DETECTORS.flatMap((d) => {
    const empties = new Set([...d.keys].map((key) => JSON.stringify(d.read(key, "", { n: 0 }))));
    return empties.size === 1 ? [[d.id, [...empties][0]!]] : [];
  }),
);

/** The detectors that read a key, in DETECTORS' order. */
export const detectorsFor = (key: string): Detector[] => DETECTORS.filter((d) => d.keys.has(key));

/** The scan pass's signature: its version and every detector's. A fold made under another is made again. */
export const SCAN_PASS = JSON.stringify([HISTORY_SCAN_VERSION, ...DETECTORS.map((d) => `${d.id}@${d.version}`)]);

/** Each detector's output for a key's text (`work.n` counts the steps; run inside `sharingLex` after the scanner to read its tokens). */
export function detect(key: string, text: string, opts: { work?: Work; only?: readonly Detector[] } = {}): DetectorOut[] {
  const work = opts.work ?? { n: 0 };
  return (opts.only ?? detectorsFor(key)).map((d) => ({ id: d.id, version: d.version, payload: JSON.stringify(d.read(key, text, work)) }));
}
