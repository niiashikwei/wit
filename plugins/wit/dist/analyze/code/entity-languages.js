/**
 * The languages entities are read from (DATA-16), one row each, which Now and History both read so a stack is
 * added in one place:
 *
 * - `reads`: whether a code file's imports make it one the project's endpoints or schema are read from (a web
 *   framework, or an ORM a schema reader keeps; every C# file, as EF's reader keeps them all). Now reads only these.
 * - `file`: one file's endpoints as History's fold reads them from a blob at a fixed path `at` (`detector_out`):
 *   Node's with its routers' bases, exports and mounts, named within the file (an imported router by its specifier
 *   as written, relative to the file); every other stack's resolved within the file on its one router "".
 * - `project`: the project's endpoints over every file of the row's languages at once, each with its file, as Now
 *   reads them: Node's resolved through every mount across files, Python's through its apps and URLconfs, JVM's,
 *   .NET's and Go's per file.
 *
 * Names, methods and route templates only (PRIV-9). Pure, linear and never throwing (each detector is).
 */
import { dotnetEndpoints } from "../detectors/endpoints-dotnet.js";
import { goEndpoints } from "../detectors/endpoints-go.js";
import { jvmEndpoints } from "../detectors/endpoints-jvm.js";
import { readEndpointsNode } from "../detectors/endpoints-node.js";
import { isServerModule } from "../detectors/endpoints-node-frameworks.js";
import { resolveEndpoints } from "../detectors/endpoints-node-mounts.js";
import { readPythonEndpoints } from "../detectors/endpoints-python.js";
                                                                                  
                                          

/** An endpoint as a reader gives it: method, route template and handler (null: none named). */
                                                                                
/** A file's read as History's fold takes it. */
                                                                                      
/** A text file. */
                                           
/** One row: see the header. */
                              
                                      
                                                           
                                                                          
  

/** Endpoints resolved within the file, on its one router "". */
export const flat = (list            )           => ({
  endpoints: list.map((e) => ({ method: e.method, template: e.path, handler: e.handler, router: "" })),
  bases: [],
  exports: [],
  mounts: [],
});

/** The fixed folder the Node reader reads at in History: deep enough that a specifier's `..` never leaves it, named as no folder is. */
const DEPTH = 32;
const NODE_DIR = "\0/".repeat(DEPTH);

/** A router id the Node reader gave (`<file>#<name>`) as the name local to the file. */
const local = (file        , id        ) => id.slice(file.length + 1);

/** An imported router (`@<module>#<name>`) as its export's name and the specifier that names its module, relative to the file. */
function imported(ref        )                                  {
  const at = ref.lastIndexOf("#");
  const segs = ref.slice(1, at).split("/");
  let kept = 0;
  while (kept < DEPTH && segs[kept] === "\0") kept++;
  const rest = segs.slice(kept).join("/");
  return { child: ref.slice(at + 1), from: kept === DEPTH ? `./${rest}` : `${"../".repeat(DEPTH - kept)}${rest}` };
}

/** A per-file stack's row: its import test, and its reader both per file and over the project. */
const perFile = (reads                         , read                                                        )                 => ({
  reads,
  file: (at, text, work) => flat(read(at, text, work)),
  project: (files, work) => files.flatMap((f) => read(f.path, f.text, work).map((e) => ({ ...e, file: f.path }))),
});
const any = (specs          , re        ) => specs.some((s) => re.test(s));

const NODE                 = {
  reads: (specs) => specs.some(isServerModule) || any(specs, /^typeorm(\/|$)/),
  file: (at, text, work) => {
    const file = `${NODE_DIR}${at}`;
    const r = readEndpointsNode(text, { path: file, work });
    return {
      endpoints: r.endpoints.map((e)               => ({ method: e.method, template: e.path, handler: e.handler, router: local(file, e.router) })),
      bases: r.bases.map((b) => ({ router: local(file, b.router), prefix: b.prefix })),
      exports: r.exports.map((x) => ({ name: x.name, router: local(file, x.router) })),
      mounts: r.mounts.map((m)            => ({ parent: local(file, m.parent), prefix: m.prefix, ...(m.child.startsWith("@") ? imported(m.child) : { child: local(file, m.child), from: null }) })),
    };
  },
  project: (files, work) =>
    resolveEndpoints(files.map((f) => ({ path: f.path, read: readEndpointsNode(f.text, { path: f.path, work }) })), { work }).map((e) => ({ ...e, file: e.router.slice(0, e.router.lastIndexOf("#")) })),
};
const JVM = perFile((specs) => any(specs, /springframework|persistence/), jvmEndpoints);

/** Each code language's row, by languageOf's name; the Node row is TypeScript's and JavaScript's alike (one resolution over both). */
export const ENTITY_LANGUAGES                                           = {
  typescript: NODE,
  javascript: NODE,
  python: {
    reads: (specs) => any(specs, /^(fastapi|flask|django|alembic|sqlalchemy)(\.|$)/),
    file: (at, text, work) => flat(readPythonEndpoints([{ path: at, text }], { work })),
    project: (files, work) => readPythonEndpoints(files, { work }),
  },
  java: JVM,
  kotlin: JVM,
  csharp: perFile(() => true, dotnetEndpoints),
  go: perFile((specs) => any(specs, /^(net\/http|github\.com\/gin-gonic\/gin)$/), goEndpoints),
};
