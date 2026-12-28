/**
 * The endpoints-node mount resolver (CODE-16, plan §5 Detectors): pure, and never throwing. Given each
 * file of a project with what `readEndpointsNode` read from it, it joins the mounts that prefix routers
 * (crossing files through the exports a mount's `@<module>#<export>` child names) into each endpoint's
 * resolved path.
 *
 * - A module is a file's path without its extension; `<dir>/index` also answers to `<dir>`.
 * - A router's prefixes are, for each mount of it, each of its parent's prefixes joined with the mount's
 *   prefix and the router's own base (a Koa `prefix`, a Hono `basePath`, Nest's global prefix). A router
 *   no resolved mount reaches is a root, at its base alone. A mount whose child names no router is dropped.
 * - A cycle is cut where it closes (the router it returns to adds nothing there), and a router keeps at
 *   most `MAX_PREFIXES` prefixes, so the work stays linear in the mounts and endpoints. The walk up the
 *   mounts keeps its own stack, so a chain of any depth resolves without recursion.
 * - A prefix or resolved path over `MAX_PATH` characters is dropped, so each is a bounded string: a router
 *   all of whose mount paths are too long, or lie under such a router, resolves to nothing, and so do the
 *   endpoints under it.
 * - Nest's controllers mount under `nest:<folder>` and `setGlobalPrefix` sets the base of `nest:<folder>`
 *   for its own file's folder: a controller takes the nearest folder above it with a global prefix, or the
 *   only one when the project has a single app.
 */
import { MAX_PATH, moduleOf } from "./endpoints-node-ids.ts";
import type { NodeRead, Work } from "./endpoints-node.ts";

export type ResolvedEndpoint = { method: string; path: string; handler: string | null; router: string };

/** The most prefixes one router keeps, however many mount paths reach it. */
export const MAX_PREFIXES = 32;

const NEST = "nest:";

/** Join route parts into one path: one `/` between segments, a leading `/`, no trailing `/` (the root is `/`). */
export function joinPath(...parts: string[]): string {
  return `/${parts.join("/").split("/").filter(Boolean).join("/")}`;
}

/** An endpoint's match key: `<METHOD> <resolved path>`, never the file. */
export const endpointKey = (e: { method: string; path: string }): string => `${e.method} ${e.path}`;

/** Each endpoint of `files` at each resolved path of its router, once per method, path and router. */
export function resolveEndpoints(files: { path: string; read: NodeRead }[], opts: { work?: Work } = {}): ResolvedEndpoint[] {
  if (!Array.isArray(files)) return [];
  let steps = 0;
  const exported = new Map<string, string>();
  for (const { path, read } of files) {
    const mod = moduleOf(String(path));
    const dir = mod.endsWith("/index") ? mod.slice(0, -"/index".length) : mod === "index" ? "" : null;
    for (const e of read.exports) {
      exported.set(`${mod}#${e.name}`, e.router);
      if (dir !== null) exported.set(`${dir}#${e.name}`, e.router);
      steps++;
    }
  }
  const resolve = (ref: string) => (ref.startsWith("@") ? exported.get(ref.slice(1)) : ref);
  const bases = new Map<string, string>();
  const nestDirs: string[] = [];
  for (const { read } of files)
    for (const b of read.bases) {
      if (b.router.startsWith(NEST) && !bases.has(b.router)) nestDirs.push(b.router.slice(NEST.length));
      bases.set(b.router, b.prefix);
    }
  /** A Nest controller's parent: the nearest folder above it with a global prefix, else the only one. */
  const nestOf = (parent: string): string => {
    if (!parent.startsWith(NEST)) return parent;
    let dir = parent.slice(NEST.length);
    while (!bases.has(NEST + dir)) {
      steps++;
      if (dir === "") return nestDirs.length === 1 ? NEST + nestDirs[0] : parent;
      dir = dir.slice(0, Math.max(0, dir.lastIndexOf("/")));
    }
    return NEST + dir;
  };
  const parents = new Map<string, { parent: string; prefix: string }[]>();
  for (const { read } of files)
    for (const m of read.mounts) {
      const child = resolve(m.child);
      steps++;
      if (child === undefined) continue;
      const list = parents.get(child) ?? [];
      list.push({ parent: nestOf(m.parent), prefix: m.prefix });
      parents.set(child, list);
    }

  // Each router's prefixes, walking up its mounts depth first on an explicit stack. A parent on the stack
  // closes a cycle and adds nothing; a parent not yet known is pushed, and its mount is read on return.
  const memo = new Map<string, string[]>();
  const onStack = new Set<string>();
  type Frame = { router: string; base: string; mounts: { parent: string; prefix: string }[]; i: number; found: Set<string>; long: boolean };
  const push = (stack: Frame[], router: string) => {
    onStack.add(router);
    stack.push({ router, base: bases.get(router) ?? "", mounts: parents.get(router) ?? [], i: 0, found: new Set(), long: false });
  };
  const prefixesOf = (router: string): string[] => {
    const stack: Frame[] = [];
    if (!memo.has(router)) push(stack, router);
    while (stack.length) {
      const f = stack[stack.length - 1]!;
      steps++;
      if (f.i < f.mounts.length) {
        const { parent, prefix } = f.mounts[f.i]!;
        if (!memo.has(parent) && !onStack.has(parent)) {
          push(stack, parent);
          continue;
        }
        f.i++;
        const known = memo.get(parent);
        if (known?.length === 0) f.long = true;
        for (const p of known ?? []) {
          steps++;
          const joined = joinPath(p, prefix, f.base);
          if (joined.length > MAX_PATH) f.long = true;
          else if (f.found.size < MAX_PREFIXES) f.found.add(joined);
        }
        continue;
      }
      stack.pop();
      onStack.delete(f.router);
      const root = joinPath(f.base);
      memo.set(f.router, f.found.size ? [...f.found] : f.long || root.length > MAX_PATH ? [] : [root]);
    }
    return memo.get(router)!;
  };

  const out: ResolvedEndpoint[] = [];
  const seen = new Set<string>();
  for (const { read } of files) {
    for (const e of read.endpoints) {
      for (const prefix of prefixesOf(e.router)) {
        const path = joinPath(prefix, e.path);
        const id = `${e.method} ${path}\0${e.router}`;
        steps++;
        if (path.length > MAX_PATH || seen.has(id)) continue;
        seen.add(id);
        out.push({ method: e.method, path, handler: e.handler, router: e.router });
      }
    }
  }
  if (opts.work) opts.work.n += steps;
  return out;
}
