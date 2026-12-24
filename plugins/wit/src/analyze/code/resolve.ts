// Import resolution (ARCH-3): an import as written maps to a tracked repo file where it can, else to an
// external package by name; an unresolvable relative path gives null. Pure over the tracked-file list: the
// collector reads tsconfig.json, go.mod and the Python source roots and passes them in the context.
//
// - JS/TS: relative paths probed with extensions and `index`, a `.js` written for a `.ts` file, then tsconfig
//   `paths` (longest prefix first) and `baseUrl`; else the package (`@scope/name` or the first path part).
// - Python: relative imports by package (one dot is the file's own package), absolute ones under the source
//   roots, as a module, a package's __init__.py, a stub, or a namespace package's first module; else the top module.
// - Go: under the module path, the package folder's first Go file (test files last); else the import path's
//   host and two parts (github.com/user/repo), or its first part for the standard library.
// - Java/Kotlin: the class file under any source root by its package folder (members and nested classes drop
//   to their class), else the package folder's first file; else the first two names (`java.util`).
// - C/C++: relative to the file, then the repository root and every `include` folder; a `./` or `../` path
//   that is found nowhere is null; else the first path part.
// - Rust: `mod x;` beside its module file, and `crate::`, `self::` and `super::` paths inside the crate.
// - C#: a namespace is not a file, so every using is external, by its first name.
//
// A context's `probe` is told of every lookup a resolution makes (a file, a folder's first file of a kind,
// Java's class and package names, the include folders), as the keys `probeKeysOf` gives for a path: History
// re-resolves an importer only when a path whose keys it looked up comes or goes.
import type { ImportScan, Resolved, ResolveContext } from "../codebaseTypes.ts";
import { languageOf } from "./languages.ts";

/** The context for one scan: the tracked files and what the collector read from the project's config. */
export function resolveContext(files: Iterable<string>, opts: Omit<ResolveContext, "files"> = {}): ResolveContext {
  return { files: files instanceof Set ? files : new Set(files), ...opts };
}

/** Folders and names indexed once per file set, so each import is a few map lookups. */
type Index = {
  /** Files directly in each folder, in path order. */
  dirs: Map<string, string[]>;
  /** Java and Kotlin files by their folder's last name and their own (`core/Service`). */
  jvmFiles: Map<string, string[]>;
  /** Folders holding Java or Kotlin files, by their last two names. */
  jvmDirs: Map<string, string[]>;
  /** The repository root and every folder named `include`, at any depth. */
  includeRoots: string[];
  /** A folder's first file of a kind (py, go, jvm), worked out once. */
  firsts: Map<string, string | null>;
};
const INDEX = new WeakMap<ReadonlySet<string>, Index>();

const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const baseOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
/** A file name without its extension (only asked of files that have one). */
const stemOf = (p: string) => {
  const b = baseOf(p);
  return b.slice(0, b.lastIndexOf("."));
};
const lastTwo = (p: string) => p.split("/").slice(-2).join("/");
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
};
const isJvm = (p: string) => p.endsWith(".java") || p.endsWith(".kt");

function indexOf(files: ReadonlySet<string>): Index {
  const known = INDEX.get(files);
  if (known) return known;
  const idx: Index = { dirs: new Map(), jvmFiles: new Map(), jvmDirs: new Map(), includeRoots: [""], firsts: new Map() };
  const sorted = [...files].sort();
  const roots = new Set<string>();
  for (const f of sorted) {
    const d = dirOf(f);
    if (!idx.dirs.has(d)) {
      idx.dirs.set(d, []);
      const parts = d.split("/");
      parts.forEach((part, k) => part === "include" && roots.add(parts.slice(0, k + 1).join("/")));
    }
    idx.dirs.get(d)!.push(f);
    if (isJvm(f)) push(idx.jvmFiles, lastTwo(inDir(d, stemOf(f))), f);
  }
  for (const [d, list] of idx.dirs) if (list.some(isJvm)) push(idx.jvmDirs, lastTwo(d), d);
  idx.includeRoots.push(...roots);
  INDEX.set(files, idx);
  return idx;
}

/** `dir` joined with a relative path (`.`, `..` handled); null when it climbs above the repository. */
function join(dir: string, rel: string): string | null {
  const out = dir ? dir.split("/") : [];
  for (const part of rel.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") out.push(part);
    else if (!out.pop()) return null;
  }
  return out.join("/");
}

/** A path inside folder `dir` ("" is the root). */
const inDir = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const local = (target: string): Resolved => ({ target, external: false });
const external = (target: string): Resolved => ({ target, external: true });

/** Where an import points: a tracked file, an external package by name, or null. */
export function resolveImport(fromPath: string, imp: Pick<ImportScan, "spec" | "kind">, ctx: ResolveContext): Resolved {
  const lang = languageOf(fromPath);
  if (!lang || !imp.spec) return null;
  const r = { from: fromPath, spec: imp.spec, ctx, idx: indexOf(ctx.files) };
  switch (lang) {
    case "javascript":
    case "typescript":
      return js(r);
    case "python":
      return python(r);
    case "go":
      return go(r);
    case "java":
    case "kotlin":
      return jvm(r);
    case "rust":
      return imp.kind === "include" ? rustMod(r) : rustUse(r);
    case "c":
    case "cpp":
      return include(r);
    default: // csharp
      return external(imp.spec.split(".")[0]!);
  }
}

type Req = { from: string; spec: string; ctx: ResolveContext; idx: Index };

/** The lookups whose answer a path's arrival or departure changes: the file itself, its folder's first
 *  files, Java's and Kotlin's class and package names, and the include folders when it is under one. */
export function probeKeysOf(path: string): string[] {
  const dir = dirOf(path);
  const keys = [`f:${path}`, `d:${dir}`];
  if (isJvm(path)) keys.push(`jf:${lastTwo(inDir(dir, stemOf(path)))}`, `jd:${lastTwo(dir)}`);
  if (dir.split("/").includes("include")) keys.push("inc");
  return keys;
}

/** Whether a path is tracked, as a lookup the probe is told of. */
function has(r: Req, path: string): boolean {
  r.ctx.probe?.(`f:${path}`);
  return r.ctx.files.has(path);
}

/** The first file in folder `dir` of a kind, in path order (Go: test files last); cached, so an import costs
 *  a lookup however large the folder. */
const KINDS: Record<"py" | "go" | "jvm", (list: string[]) => string | undefined> = {
  py: (list) => list.find((f) => f.endsWith(".py")),
  go: (list) => list.find((f) => f.endsWith(".go") && !f.endsWith("_test.go")) ?? list.find((f) => f.endsWith(".go")),
  jvm: (list) => list.find(isJvm),
};
function firstIn(r: Req, dir: string, kind: keyof typeof KINDS): string | null {
  r.ctx.probe?.(`d:${dir}`);
  const key = `${kind}:${dir}`;
  if (!r.idx.firsts.has(key)) r.idx.firsts.set(key, KINDS[kind](r.idx.dirs.get(dir) ?? []) ?? null);
  return r.idx.firsts.get(key)!;
}

/** The first candidate that is a tracked file. */
const first = (r: Req, candidates: string[]) => candidates.find((c) => has(r, c)) ?? null;

// ---------------------------------------------------------------- JS/TS

const JS_EXTS = [".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"];
const WRITTEN_AS: [string, string[]][] = [[".js", [".ts", ".tsx"]], [".jsx", [".tsx"]], [".mjs", [".mts"]], [".cjs", [".cts"]]];

function probeJs(r: Req, p: string | null): string | null {
  if (p === null) return null;
  const swapped = WRITTEN_AS.filter(([w]) => p.endsWith(w)).flatMap(([w, to]) => to.map((t) => p.slice(0, -w.length) + t));
  return first(r, [p, ...swapped, ...JS_EXTS.map((e) => p + e), ...JS_EXTS.map((e) => inDir(p, "index" + e))]);
}

const isRelative = (spec: string) => spec === "." || spec === ".." || spec.startsWith("./") || spec.startsWith("../");

function js(r: Req): Resolved {
  const { spec } = r;
  if (isRelative(spec)) return found(probeJs(r, join(dirOf(r.from), spec)));
  if (spec.startsWith("/")) return null;
  const ts = r.ctx.tsPaths;
  if (ts) {
    const hit = mapped(r, ts.baseUrl, ts.paths) ?? probeJs(r, join(ts.baseUrl, spec));
    if (hit) return local(hit);
  }
  const parts = spec.split("/");
  return external(spec.startsWith("@") && parts.length > 1 ? `${parts[0]}/${parts[1]}` : parts[0]!);
}

/** tsconfig `paths`: an exact key, else the wildcard key with the longest prefix; its first target that exists. */
function mapped(r: Req, baseUrl: string, paths: Record<string, string[]>): string | null {
  let best: { star: string; targets: string[] } | null = null;
  let bestLen = -1;
  for (const [key, targets] of Object.entries(paths)) {
    const star = key.indexOf("*");
    if (star < 0) {
      if (key === r.spec) return firstTarget(r, baseUrl, targets, "");
      continue;
    }
    const pre = key.slice(0, star);
    const suf = key.slice(star + 1);
    if (pre.length > bestLen && r.spec.length >= pre.length + suf.length && r.spec.startsWith(pre) && r.spec.endsWith(suf)) {
      best = { star: r.spec.slice(pre.length, r.spec.length - suf.length), targets };
      bestLen = pre.length;
    }
  }
  return best && firstTarget(r, baseUrl, best.targets, best.star);
}

function firstTarget(r: Req, baseUrl: string, targets: string[], star: string): string | null {
  for (const t of targets) {
    const hit = probeJs(r, join(baseUrl, t.replace("*", star)));
    if (hit) return hit;
  }
  return null;
}

const found = (target: string | null): Resolved => (target === null ? null : local(target));

// ---------------------------------------------------------------- Python

function probePy(r: Req, p: string): string | null {
  // a namespace package (a folder with no __init__.py) stands for its first module
  const ns = p ? firstIn(r, p, "py") : null;
  return first(r, [p + ".py", inDir(p, "__init__.py"), p + ".pyi"]) ?? ns;
}

function python(r: Req): Resolved {
  const { spec } = r;
  const dots = spec.length - spec.replace(/^\.+/, "").length;
  const path = spec.slice(dots).split(".").join("/");
  if (dots) {
    let base: string | null = dirOf(r.from);
    for (let k = 1; k < dots && base !== null; k++) base = join(base, "..");
    return base === null ? null : found(probePy(r, path ? inDir(base, path) : base));
  }
  for (const root of r.ctx.pythonRoots ?? [""]) {
    const hit = probePy(r, inDir(root, path));
    if (hit) return local(hit);
  }
  return external(spec.split(".")[0]!);
}

// ---------------------------------------------------------------- Go

function go(r: Req): Resolved {
  const mod = r.ctx.goModule;
  const { spec } = r;
  if (mod && (spec === mod || spec.startsWith(mod + "/"))) {
    return found(firstIn(r, spec.slice(mod.length + 1), "go"));
  }
  const parts = spec.split("/");
  return external(parts[0]!.includes(".") ? parts.slice(0, 3).join("/") : parts[0]!);
}

// ---------------------------------------------------------------- Java and Kotlin

function jvm(r: Req): Resolved {
  const segs = r.spec.split(".").filter((s) => s !== "*");
  const wildcard = r.spec.endsWith(".*");
  if (!wildcard)
    for (let k = segs.length; k >= Math.max(1, segs.length - 2); k--) {
      const suffix = segs.slice(0, k).join("/");
      r.ctx.probe?.(`jf:${lastTwo(suffix)}`);
      const hit = (r.idx.jvmFiles.get(lastTwo(suffix)) ?? []).find((f) => {
        const bare = f.slice(0, f.lastIndexOf("."));
        return bare === suffix || bare.endsWith("/" + suffix);
      });
      if (hit) return local(hit);
    }
  const pkg = (wildcard ? segs : segs.slice(0, -1)).join("/");
  if (pkg) r.ctx.probe?.(`jd:${lastTwo(pkg)}`);
  const dir = pkg ? (r.idx.jvmDirs.get(lastTwo(pkg)) ?? []).find((d) => d === pkg || d.endsWith("/" + pkg)) : undefined;
  if (dir !== undefined) return local(firstIn(r, dir, "jvm")!);
  return external(segs.slice(0, 2).join("."));
}

// ---------------------------------------------------------------- Rust

/** The folder a Rust file's child modules live in: its own folder for mod.rs, lib.rs and main.rs, else one named after it. */
function moduleDir(path: string): string {
  const stem = stemOf(path);
  return stem === "mod" || stem === "lib" || stem === "main" ? dirOf(path) : inDir(dirOf(path), stem);
}

/** A module path in folder `dir`: `name.rs` or `name/mod.rs`. */
const rustFile = (r: Req, p: string) => first(r, [p + ".rs", inDir(p, "mod.rs")]);

function rustMod(r: Req): Resolved {
  return found(rustFile(r, inDir(moduleDir(r.from), r.spec)));
}

function rustUse(r: Req): Resolved {
  const segs = r.spec.split("::");
  const head = segs[0]!;
  if (head !== "crate" && head !== "self" && head !== "super") return external(head);
  let base: string | null = head === "crate" ? crateRoot(r) : moduleDir(r.from);
  let k = 1;
  if (head === "super") {
    base = join(base!, "..");
    while (segs[k] === "super" && base !== null) {
      base = join(base, "..");
      k++;
    }
  }
  if (base === null) return null;
  // the longest leading module path that is a file; an item named after it stays in that module
  for (let end = segs.length; end > k; end--) {
    const hit = rustFile(r, inDir(base, segs.slice(k, end).join("/")));
    if (hit) return local(hit);
  }
  return found(first(r, [inDir(base, "mod.rs"), base + ".rs", inDir(base, "lib.rs"), inDir(base, "main.rs")]));
}

/** The nearest folder at or above the file's holding lib.rs or main.rs; null when there is none. */
function crateRoot(r: Req): string | null {
  for (let d: string | null = dirOf(r.from); d !== null; d = d ? dirOf(d) : null)
    if (has(r, inDir(d, "lib.rs")) || has(r, inDir(d, "main.rs"))) return d;
  return null;
}

// ---------------------------------------------------------------- C and C++

function include(r: Req): Resolved {
  const { spec } = r;
  r.ctx.probe?.("inc");
  const hit = first(r, [dirOf(r.from), ...r.idx.includeRoots].map((d) => join(d, spec)).filter((p): p is string => p !== null));
  if (hit) return local(hit);
  return isRelative(spec) ? null : external(spec.split("/")[0]!);
}
