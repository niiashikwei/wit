/**
 * Mounts (QUAL-14, plan §3 `mount_spans` and §5 Endpoints): a router mounted at a prefix on another
 * router, resolved at fold time against the files at that commit, so a commit that edits only the
 * mounting file (`app.use('/v2', r)`) changes the paths of the router's endpoints. Pure.
 *
 * - A mount's child is a router of the mounting file, or the router another file exports under the
 *   child's name; that file is named by a relative module specifier, found by the keys a file answers
 *   to (its path without its extension, and an index file's folder). A bare specifier (a package) or
 *   one above the root names no file.
 * - An edge is a `mount_spans` row: the mounting file's lineage (`src`), the child's file's (`dst`) and
 *   `prefix`, which holds `[prefix, parent router, child router]` as JSON, so two routers of one file
 *   mounted at one prefix stay two rows.
 * - A router's paths are every chain of mounts down to it from a root (a router no mount reaches), each
 *   prefix and the routers' own bases joined with one slash; a mount whose parent is already on the
 *   chain closes a cycle and is cut there; at most MAX_PATHS paths.
 */
import { routePath } from "../detectors/endpoints-python.js";
                                                

/** A mount as a span holds it, with its prefix column read. */
                                                                                                                
/** The most paths one router is given. */
export const MAX_PATHS = 32;

const noExt = (p        ) => p.replace(/\.[^./]+$/, "");

/** The module keys a file answers to: its path without its extension, and an index file's folder. */
export function moduleKeys(path        )           {
  const base = noExt(path);
  const slash = base.lastIndexOf("/");
  return base.slice(slash + 1) === "index" ? [base, base.slice(0, Math.max(0, slash))] : [base];
}

/** The keys a relative specifier written in file `path` may name: the path it resolves to, then without its extension; none for a bare one or one above the root. */
export function specKeys(path        , spec        )           {
  if (!/^\.\.?(\/|$)/.test(spec)) return [];
  const parts = path.split("/").slice(0, -1);
  for (const s of spec.split("/")) {
    if (s === "..") {
      if (!parts.length) return [];
      parts.pop();
    } else if (s !== "." && s !== "") parts.push(s);
  }
  const at = parts.join("/");
  return [...new Set([at, noExt(at)])];
}

/**
 * File `src`'s mounts at `path` by its read, each child resolved: `fileAt` gives the file a module key
 * names, `exportsOf` the routers a file exports. Also the keys its specifiers name (`wants`), found or
 * not, so a file appearing there later resolves them again.
 */
export function mountsOf(
  src        ,
  path        ,
  read            ,
  fileAt                                     ,
  exportsOf                                                     ,
)                                          {
  const edges = new Map                   ();
  const wants           = [];
  for (const m of read.mounts) {
    let dst = src;
    let child                     = m.child;
    if (m.from !== null) {
      const keys = specKeys(path, m.from);
      wants.push(...keys);
      const found = keys.map(fileAt).find((f) => f !== undefined);
      child = found === undefined ? undefined : exportsOf(found)?.find((x) => x.name === m.child)?.router;
      dst = found ;
    }
    if (child === undefined) continue;
    const prefix = JSON.stringify([m.prefix, m.parent, child]);
    edges.set(`${dst}\0${prefix}`, { src, dst, prefix, at: m.prefix, parent: m.parent, child });
  }
  return { edges: [...edges.values()], wants: [...new Set(wants)] };
}

/**
 * Router `router` of `file`'s resolved prefixes: `into` gives the mounts into a file, `baseOf` a router's
 * own prefix. A router reached by no mount (or only by ones that close a cycle) is a root at its base.
 * What no cut touched is worked out once.
 */
export function routerPaths(file        , router        , into                               , baseOf                                          )           {
  const on = new Set        ();
  const memo = new Map                  ();
  const walk = (f        , r        )                                    => {
    const k = `${f}\0${r}`;
    const known = memo.get(k);
    if (known) return { paths: known, cut: false };
    on.add(k);
    const base = baseOf(f, r);
    const out = new Set        ();
    let reached = false;
    let cut = false;
    for (const m of into(f)) {
      if (m.child !== r) continue;
      if (on.has(`${m.src}\0${m.parent}`)) {
        cut = true;
        continue;
      }
      reached = true;
      const up = walk(m.src, m.parent);
      cut ||= up.cut;
      for (const p of up.paths) if (out.size < MAX_PATHS) out.add(routePath([p, m.at, base]));
    }
    on.delete(k);
    const paths = reached ? [...out].sort() : [routePath([base])];
    if (!cut) memo.set(k, paths);
    return { paths, cut };
  };
  return walk(file, router).paths;
}

/** The files `seeds` reach through mounts (`outOf`: the mounts a file makes), the seeds among them, each once. */
export function downstream(seeds                  , outOf                               )              {
  const seen = new Set(seeds);
  const todo = [...seen];
  while (todo.length) for (const m of outOf(todo.pop() )) if (!seen.has(m.dst)) todo.push((seen.add(m.dst), m.dst));
  return seen;
}
