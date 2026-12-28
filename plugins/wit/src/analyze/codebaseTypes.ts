import type { CodeMetrics } from "./codeMetrics.ts";
import type { EntityGraphs } from "./history/graph.ts";
/**
 * The Code view's shared shapes (ARCH-1..ARCH-14): what the scanner adds per file, how imports resolve,
 * and the wit_codebase answer the view draws. Types only: the scanner (analyze/code), the analysis
 * (analyze/architecture.ts) and the renderers (web/src/code) all code against these.
 */

// ---------------------------------------------------------------- (a) scanner output, added to FileScan

export type ImportKind = "static" | "reexport" | "require" | "dynamic" | "include" | "use";
/** One import as written: the specifier text, never resolved here (the scanner is per file and pure). */
export type ImportScan = { spec: string; line: number; kind: ImportKind; names: string[] /* imported names, [] if all or unknown */ };
export type SymbolKind = "class" | "interface" | "struct" | "enum" | "type" | "trait" | "object" | "module" | "function" | "main" /* the file runs itself */;
/** A declared type-like symbol (functions stay in FnScan; exported top-level functions appear here as kind "function"). */
export type SymbolScan = { name: string; kind: SymbolKind; line: number; exported: boolean };
// FileScan gains: imports: ImportScan[]; symbols: SymbolScan[]

// ---------------------------------------------------------------- (a) resolution and store rows
/** Pure: map a specifier to a tracked repo file, or to an external package name. */
export type Resolved = { target: string; external: false } | { target: string /* package name */; external: true } | null; // null: unresolvable relative path
export type ResolveContext = {
  files: ReadonlySet<string>;              // tracked paths, repo-relative
  tsPaths?: { baseUrl: string; paths: Record<string, string[]> } | null;
  goModule?: string | null;
  pythonRoots?: string[];                  // e.g. ["", "src"]
  probe?: (key: string) => void;           // told of each lookup a resolution makes (History's reverse index)
};
// table code_imports(path, target, spec, line, kind, external)   primary key (path, line, spec)
// table code_symbols(path, name, kind, line, exported)           primary key (path, line, name)

// ---------------------------------------------------------------- (b) analysis, the wit_codebase answer
export type Level = "system" | "module" | "file" | "function";
export type Measure = "complexity" | "churn" | "coverage" | "size";

export interface ModuleNode {
  path: string;            // folder, "" for the root
  name: string;
  files: number;
  nloc: number;
  functions: number;
  symbols: number;
  maxCyclomatic: number | null;
  churn: number;           // lines added + deleted in range
  coverage: number | null; // line share from the newest report
  hotspots: number;
  fanIn: number;           // distinct modules importing it
  fanOut: number;          // distinct modules it imports
  instability: number | null; // fanOut / (fanIn + fanOut)
  children: ModuleNode[];  // only to the requested depth
}
export interface Edge { from: string; to: string; weight: number /* import statements */; cyclic: boolean }
/** `muted`: Now's flag for this very cycle or break is muted (ARCH-31); it still counts. */
export interface Cycle { members: string[]; edges: number; muted?: true }
export interface RuleBreak { rule: string; from: string; to: string; line: number; spec: string; muted?: true }
export type InsightKind = "cycle" | "rule" | "hub" | "untested-hub" | "hotspot-in-hub" | "orphan" | "external" | "liskov" | "interface" | "more-cycles";
/** Where to break a cycle: its lightest edge, with the first import line (null between folders). */
export interface Cut { from: string; to: string; imports: number; line: number | null }
export interface Insight {
  kind: InsightKind;
  severity: "bad" | "warn" | "info";
  title: string;           // plain words, no markup
  evidence: string;
  focus: string;           // path to drill into
  metric: string;          // registry id, e.g. arch.cycles
  why?: string;            // why it matters, one sentence per kind
  members?: { path: string; label: string }[]; // a cycle's members in order, each with the short name its evidence uses
  cut?: Cut;               // a cycle's lightest edge
  anchor?: string;         // an id on the page to jump to instead of a level ("more-cycles": the Import cycles heading)
}

/** The Map's families of flags in Now (ARCH-22): what the code scan, git and the rules give a file; SOLID's L and I (2.14, ARCH-30) from the design proxies. */
export type MapFamily = "solid" | "solid-l" | "solid-i" | "coupling" | "cycles" | "complexity" | "hotspot";
/** A flag on a file: its family, whether it was observed or is only likely, and `muted` when every flag of Now's behind it is muted (ARCH-31). */
export interface MapFlag { family: MapFamily; observed: boolean; muted?: true }
/** A file on the Map (ARCH-11): HEAD's path and blob bytes, the group (module or part) it is drawn in, the scan's
 *  figures (null when the scan didn't read it), churn in the range, line coverage, the AI product of the newest
 *  commit that changed it (null: no AI mark) and its flags in family order. */
export interface MapFile {
  path: string; group: string; bytes: number; scanned: boolean;
  nloc: number | null; complexity: number | null; churn: number; coverage: number | null; who: string | null;
  flags: MapFlag[];
}
/** An entity on the Map (ARCH-36): its focus key (`api:` or `db:` then its display key), root, kind, the label its
 *  cell shows and the focus above it (its root, or a column's table). */
export interface MapEntity { key: string; root: "api" | "db" | "ci"; kind: "endpoint" | "table" | "column" | "job" | "stage" | "service" | "resource" | "infra-file"; label: string; parent: string }
/** A type's DDD role as a method carries it (ARCH-37): the role and its confidence (`likely`: conventions alone; `set`: wit.json). */
export interface MapRole { role: string; confidence: string }
/** The Map's files at a level, the project's other files counted (not code), and how many the cap left out. */
export interface CodeMap { files: MapFile[]; other: number; capped: number }
/**
 * A flag in Now as the panel's Mute names it, as a tuple to keep the answer small (PERF-7: a large project has hundreds):
 * its key's rule id, subject paths and symbol name (a symbol's owner is always null in Now), and 1 when it is muted.
 */
export type NowKey = [rule: string, paths: string[], name: string | null, muted: 0 | 1];
/** HEAD's tree as one ls-tree read gives it (collect/headtree.ts). */
export type MapTree = { files: { path: string; bytes: number }[]; other: number; capped: number };

export interface CodebaseAnswer {
  level: Level;
  focus: string;           // "" at system level
  depth: number;           // module folder depth used
  scanned: { files: number; skipped: number; at: number | null; pending: number };
  approximate: true;
  notes: string[];
  key: { modules: number; cycles: number; ruleBreaks: number; hotspots: number; hubs: number; orphans: number; designBreaks: number }; // the key numbers; hubs, orphans and SOLID's likely L and I breaks are every one in scope (arch.hubs, arch.orphans, code.designBreaks), not only those the insights show
  modules: ModuleNode[];   // system: top modules; module: its children
  edges: Edge[];           // between the shown nodes
  cycles: Cycle[];
  ruleBreaks: RuleBreak[];
  insights: Insight[];     // ranked
  external: { name: string; files: number }[];
  metrics?: CodeMetrics;   // system level: the metrics scorecard's static values (ARCH-17)
  file?: {                 // level "file", and a function's file (the symbol level draws it)
    path: string; language: string | null; nloc: number;
    imports: { target: string; spec: string; line: number; external: boolean }[];
    importers: { path: string; line: number }[];
    symbols: SymbolScan[];
    /** `name` as a focus names it after `#`: Owner.name for a method, so `path#name` opens that very function;
     *  `owner`: the class, struct, interface, impl or object it is a method of, null for a free function;
     *  `flags`: complexity and change risk (observed) by `flaggedFn`, the rule the Map flags a file by;
     *  `role`: its type's DDD role (ARCH-37), null for none. */
    functions: { name: string; owner: string | null; startLine: number; cyclomatic: number; cognitive: number; nloc: number; flags: MapFlag[]; role: MapRole | null }[];
    churn: number; coverage: number | null; hotspot: boolean;
    claude: { reads: number; edits: number };
  };
  /** The Map's files (system and module levels, when HEAD's tree is read): null when HEAD can't be read. */
  map?: CodeMap | null;
  /** Now's flags by their mute keys (ARCH-31), muted ones said so, wherever the Map is drawn: the panel's Mute names a flag by its key. The page's alone: never over MCP. */
  now?: NowKey[];
  /** The Map's entities in Now (ARCH-36), at the system and an entity focus: endpoints, then tables and their columns. */
  entities?: MapEntity[];
  /** The entity graphs (ARCH-39, history/graph.ts): Layers by role at the system, the ER graph at a `db:` focus, endpoint → module → table at an `api:` one. */
  graphs?: Partial<EntityGraphs>;
  /** At db: and its keys: what the schema replay couldn't read and where models and migrations disagree, each a sentence (ARCH-35). */
  schemaNotes?: string[];
  /** A function: its own `name` and the `owner` it is a method of (null for a free function). */
  fn?: { path: string; name: string; owner: string | null; startLine: number; endLine: number; nloc: number; params: number; cyclomatic: number; cognitive: number; nesting: number };
}

// ---------------------------------------------------------------- (c) renderers (web/src/code/*.js, pure)
// treemap(nodes: {id,label,value,colorValue}[], box:{w,h}) -> {id,x,y,w,h}[]   squarified
// layered(nodes: string[], edges: Edge[]) -> {id,x,y,layer}[] + routed edges    SCC condensation, barycentre
// matrix(nodes, edges) -> rows for an accessible table
// render*(...) -> HTML/SVG string; escapes every string; never mutates input
