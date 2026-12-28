/**
 * Compose files (CODE-33): each service by key and its `depends_on` edges, read through the YAML-subset
 * reader (`openapi-yaml.ts`). Pure, linear and never throwing.
 *
 * - A service is a key of a document's top-level `services:` mapping whose value is a mapping and whose
 *   key is compose's: a letter or digit, then letters, digits, `.`, `_` and `-`, at most 128 characters.
 *   So `x-` extension blocks, top-level `networks`, `volumes`, `configs` and `secrets`, a `services:`
 *   nested under another key or written as a list have none.
 * - A file's documents merge as compose merges them: a service once, at its first place, with every
 *   document's edges and the last image declared.
 * - Its `depends_on`, a list of names or a mapping of names to conditions, gives each edge once, in order,
 *   to a service the file defines other than itself. `links:`, `volumes_from:`, `network_mode:`,
 *   `extends:` and text anywhere else are no edge.
 * - Only keys, edges and a declared image that is a plain image reference are kept: never an
 *   `environment:`, `env_file`, `build.args`, label, command or secret value, or an image with userinfo
 *   or an interpolation.
 *
 * The match keys are `service <key>` and `depends <service> <service>`; each service is also a
 * `compose-service` entity by its display eid `compose:<path>#<key>` (§5: hash(compose lineage, key)).
 */
                                                
import { readYamlDocuments,            } from "./openapi-yaml.js";

                                                                                  
                                                                                                                                  

const KEY = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const isKey = (v        ) => KEY.test(v);

// An image reference as Docker reads one: [domain/]path[/path…][:tag][@digest], where a first component
// is a domain only when it has a `.` or a port or is `localhost`, and paths are lower case.
const LABEL = "[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?";
const DOMAIN = `(?:localhost(?::[0-9]+)?|${LABEL}(?:\\.${LABEL})+(?::[0-9]+)?|${LABEL}:[0-9]+)`;
const PATH = "[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*";
const TAG = ":[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}";
const DIGEST = "@[A-Za-z][A-Za-z0-9]*(?:[-_+.][A-Za-z][A-Za-z0-9]*)*:[0-9a-fA-F]{32,}";
const IMAGE = new RegExp(`^(?:${DOMAIN}/)?${PATH}(?:/${PATH})*(?:${TAG})?(?:${DIGEST})?$`);
const MAX_IMAGE = 255;

/** The image a service declares, when it is a plain image reference. */
function imageOf(raw       , work      )                     {
  if (typeof raw !== "string" || raw.length > MAX_IMAGE) return undefined;
  work.n += raw.length;
  return IMAGE.test(raw) ? raw : undefined;
}

/** The names a `depends_on` gives: a list's strings or a mapping's keys (a bare string is none). */
function namesOf(dependsOn       )           {
  if (dependsOn instanceof Map) return [...dependsOn.keys()];
  return Array.isArray(dependsOn) ? dependsOn.filter((n)              => typeof n === "string") : [];
}

/** The services of a file's parsed documents, in the order first written, merged as compose merges them. */
export function servicesOf(docs         , work       = { n: 0 })                   {
  const found = new Map                                           ();
  for (const doc of docs) {
    const services = doc instanceof Map ? doc.get("services") : null;
    if (!(services instanceof Map)) continue;
    for (const [key, def] of services) {
      work.n++;
      if (!isKey(key) || !(def instanceof Map)) continue;
      const s = found.get(key) ?? found.set(key, { names: [], image: null }).get(key) ;
      for (const n of namesOf(def.get("depends_on") ?? null)) (s.names.push(n), work.n++);
      if (def.has("image")) s.image = def.get("image") ;
    }
  }
  return [...found].map(([key, s]) => {
    const dependsOn = [...new Set(s.names.filter((n) => n !== key && found.has(n)))];
    const image = imageOf(s.image, work);
    return image === undefined ? { key, dependsOn } : { key, dependsOn, image };
  });
}

/** The services in a compose file's text (all its documents). */
export function composeServices(text        , work       = { n: 0 })                   {
  return servicesOf(readYamlDocuments(text, work), work);
}

/** The match keys of a file's services: `service <key>`, then each `depends <service> <service>`. */
export function composeKeys(services                  )           {
  return services.flatMap((s) => [`service ${s.key}`, ...s.dependsOn.map((d) => `depends ${s.key} ${d}`)]);
}

/** Each service as a `compose-service` entity by its display eid, with `dependsOn` as eids and its image when declared. */
export function composeEntities(path        , services                  )                  {
  const eid = (key        ) => `compose:${path}#${key}`;
  return services.map((s) => ({
    id: eid(s.key),
    kind: "compose-service",
    name: s.key,
    attrs: s.image === undefined ? { dependsOn: s.dependsOn.map(eid) } : { dependsOn: s.dependsOn.map(eid), image: s.image },
  }));
}
