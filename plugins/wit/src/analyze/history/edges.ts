/**
 * History's file-level import edges, kept at fold time (DATA-15): at each commit, every file's imports as
 * its scan wrote them, resolved against that commit's file set and config by ARCH-3's resolver, local
 * targets only, never a file to itself, each (importer, target) once. Files are named by their identity
 * (the fold's id for a lineage across renames), so an edge survives its ends being renamed only when the
 * import still resolves.
 *
 * Kept incrementally, with a reverse index: each resolution records the lookups it made (resolve.ts's
 * probe keys), and the index maps each key to the importers that looked it up. A commit re-resolves its
 * touched files, and the importers whose lookups the paths it added or removed answer differently (a
 * path's `probeKeysOf`); a tsconfig, go.mod or Python-roots change re-resolves every importer. What it
 * returns is exactly the edges opened and closed.
 */
import type { ImportKind, ResolveContext } from "../codebaseTypes.ts";
import { probeKeysOf, resolveContext, resolveImport } from "../code/resolve.ts";

/** What resolution reads besides the file set: tsconfig's paths, go.mod's module, the Python roots. */
export type Config = Omit<ResolveContext, "files" | "probe">;
/**
 * The config resolution reads in a tree of `paths`, from the root's tsconfig.json and go.mod as `read`
 * gives their scans (null: none, or not scanned), and the Python roots (src/ too when the tree has it).
 * The fold and `commitFacts` both work it out here.
 */
export function configAt(paths: Iterable<string>, read: (path: string) => unknown): Config {
  return { ...configFiles((path) => read(path)), pythonRoots: pythonRoots(hasSrc(paths)) };
}
/** The config fields read from a file at the root, by the file each is read from (configAt and configAfter both read this). */
const CONFIG_FILES = { tsPaths: "tsconfig.json", goModule: "go.mod" } as const;
type FileConfig = { tsPaths: ResolveContext["tsPaths"]; goModule: string | null };
/** Each file-read field, from `value` given its file's path and the field. */
const configFiles = (value: (path: string, field: keyof FileConfig) => unknown) =>
  Object.fromEntries(Object.entries(CONFIG_FILES).map(([field, path]) => [field, value(path, field as keyof FileConfig)])) as FileConfig;
const SRC = "src/";
const pythonRoots = (src: boolean) => (src ? ["", "src"] : [""]);
const hasSrc = (paths: Iterable<string>) => {
  for (const p of paths) if (p.startsWith(SRC)) return true;
  return false;
};
/**
 * The config after a commit, from `was` before it: configAt's on the tree after, read again only where the commit's
 * `moves` (each changed file's path before and after; null: added or gone) reach. A config file changed or gone is
 * read again, a src/ file there after means a src/ folder, and only a src/ file gone looks through `paths` (the tree
 * after) for another. A commit touching none of them reads nothing: at xl, configAt over 100,000 files each commit
 * was most of the fold's garbage (PERF-8's filler RSS).
 */
export function configAfter(was: Config, moves: [string | null, string | null][], paths: () => Iterable<string>, read: (path: string) => unknown): Config {
  const touched = new Set(moves.flat());
  const src = moves.some(([, after]) => after?.startsWith(SRC)) || (moves.some(([before]) => before?.startsWith(SRC)) ? hasSrc(paths()) : was.pythonRoots!.length > 1);
  return { ...configFiles((path, field) => (touched.has(path) ? read(path) : was[field])), pythonRoots: pythonRoots(src) };
}
/** A file at a commit: its path and its imports as written. */
export type FileState = { path: string; imports: { spec: string; kind: ImportKind }[] };
export type Edge = { src: number; dst: number };
/** A file whose path or imports changed at a commit, or that is gone (null). */
export type Change = { id: number; state: FileState | null };

/** An edge index over `initial` (every file resolved once), to be updated commit by commit. */
export function edgeIndex(initial: { id: number; state: FileState }[], config: Config) {
  const files = new Map<number, FileState>();
  const byPath = new Map<string, number>();
  const out = new Map<number, Set<number>>();
  const reverse = new Map<string, Set<number>>();
  const looked = new Map<number, Set<string>>();
  let cfg = config;
  // The resolver's context, made again when the file set or the config changes (its index is per set).
  let ctx: ResolveContext | null = null;

  const forget = (id: number) => {
    for (const k of looked.get(id) ?? []) {
      const s = reverse.get(k)!;
      s.delete(id);
      if (!s.size) reverse.delete(k);
    }
    looked.delete(id);
  };
  const diff = (id: number, now: Set<number>, opened: Edge[], closed: Edge[]) => {
    const old = out.get(id) ?? new Set<number>();
    for (const dst of now) if (!old.has(dst)) opened.push({ src: id, dst });
    for (const dst of old) if (!now.has(dst)) closed.push({ src: id, dst });
    if (now.size) out.set(id, now);
    else out.delete(id);
  };
  const resolve = (id: number, opened: Edge[], closed: Edge[]) => {
    forget(id);
    const f = files.get(id)!;
    const keys = new Set<string>();
    ctx ??= resolveContext(byPath.keys(), cfg);
    const c: ResolveContext = { ...ctx, probe: (k) => keys.add(k) };
    const now = new Set<number>();
    for (const i of f.imports) {
      const r = resolveImport(f.path, i, c);
      const dst = r && !r.external ? byPath.get(r.target) : undefined;
      if (dst !== undefined && dst !== id) now.add(dst);
    }
    for (const k of keys) {
      const s = reverse.get(k) ?? new Set<number>();
      s.add(id);
      reverse.set(k, s);
    }
    // A file that looked nothing up (no imports: most files) keeps no entry: an empty set each was 19 MB at xl's base (PERF-8).
    if (keys.size) looked.set(id, keys);
    diff(id, now, opened, closed);
  };

  const index = {
    /**
     * One commit's changes (and the config, when it changed): the edges opened and closed, and how many
     * files were resolved again.
     */
    update(changes: Change[], config: Config | null): { opened: Edge[]; closed: Edge[]; resolved: number } {
      const opened: Edge[] = [];
      const closed: Edge[] = [];
      const again = new Set<number>();
      const keys = new Set<string>();
      // Every path that leaves first, so a path another file takes in the same commit is that file's.
      for (const { id, state } of changes) {
        const old = files.get(id);
        if (old && old.path !== state?.path) {
          if (byPath.get(old.path) === id) byPath.delete(old.path);
          for (const k of probeKeysOf(old.path)) keys.add(k);
          ctx = null;
        }
      }
      for (const { id, state } of changes) {
        if (!state) {
          files.delete(id);
          forget(id);
          diff(id, new Set(), opened, closed);
          continue;
        }
        if (files.get(id)?.path !== state.path) {
          byPath.set(state.path, id);
          for (const k of probeKeysOf(state.path)) keys.add(k);
          ctx = null;
        }
        files.set(id, state);
        again.add(id);
      }
      if (config) {
        cfg = config;
        ctx = null;
        for (const id of files.keys()) again.add(id);
      }
      for (const k of keys) for (const id of reverse.get(k) ?? []) again.add(id);
      for (const id of again) resolve(id, opened, closed);
      return { opened, closed, resolved: again.size };
    },
    /** Every edge now, by importer then target. */
    edges(): Edge[] {
      return [...out]
        .flatMap(([src, dsts]) => [...dsts].map((dst) => ({ src, dst })))
        .sort((a, b) => a.src - b.src || a.dst - b.dst);
    },
  };
  index.update(initial, null);
  return index;
}
