// The Map's legend (ARCH-22): one entry table, each entry a channel and value a cell is drawn with, the word its
// name says, and the release it comes from (History's arrive in 2.13). The legend, the cells' classes and their
// accessible names all read it, so what the legend shows is what a cell is drawn with and what its name says.
// Also: a file's severity from its flags, its tone under each Colour by, and its name. Pure. Names carry an hx
// prefix: the page bundle shares one scope.
import { fmtCount, fmtNum, fmtPct } from "../format.js";
import { PRODUCT_ORDER, productLabel } from "../lens.js";

/** Severity's words, calm to severe. */
const HX_SEV_WORDS = ["No flags", "Low", "Medium", "High", "Severe"];

/**
 * The entry table. channel: fill (a cell's class under a colour), glyph (a family's glyph), glyph-fill (filled
 * or hollow), hatch (not measured), ring (selected), opacity (filtered out); in History (2.13) outline (the outer
 * stroke: changed, a dashed ghost removed, dotted not yet added), arrow (from a renamed file's old place), pip (a
 * flag new, worse or reintroduced in (A, playhead]), check (a flag fixed there) and tick (a file the last step of
 * the transport touched, under reduced motion; with motion it pulses instead) and slash (a muted flag's glyph, ARCH-31); in 2.14
 * keyline (a kind: an entity's, or a DDD role a type's methods carry, each with its own dash and label). A family
 * has its group (HX_GROUPS), whether Wit observes it (its sample glyph filled) or finds it likely (hollow) and the
 * short word its count strip says; a mark has the words the legend shows it with.
 */
export const HX_LEGEND = [
  ...HX_SEV_WORDS.map((word, i) => ({ id: `sev${i}`, channel: "fill", colour: "flags", value: `hx-s${i}`, word, from: "2.12" })),
  { id: "solid", channel: "glyph", value: "solid", short: "S", word: "single responsibility", label: "Single responsibility", group: "solid", observed: false, from: "2.12", about: "A source file of 400 or more code lines that grew in the range: likely doing more than one job." },
  { id: "solid-l", channel: "glyph", value: "solid-l", short: "L", word: "Liskov substitution", label: "Liskov substitution", group: "solid", observed: false, from: "2.14", about: "A subtype that overrides a member its base implements with a body that only refuses or is empty: likely breaking code written for the base." },
  { id: "solid-i", channel: "glyph", value: "solid-i", short: "I", word: "interface segregation", label: "Interface segregation", group: "solid", observed: false, from: "2.14", about: "A class that stubs some of an interface's members while it implements others: the interface is likely wider than it needs." },
  { id: "coupling", channel: "glyph", value: "coupling", short: "D", word: "coupling and layering", label: "Coupling and layering", group: "solid", observed: true, from: "2.12", about: "An import that breaks one of the layering rules in .claude/wit.json (architecture.rules)." },
  { id: "cycles", channel: "glyph", value: "cycles", short: "cycles", word: "import cycle", label: "Import cycles", group: "design", observed: true, from: "2.12", about: "The file is in a ring of files that import each other." },
  { id: "complexity", channel: "glyph", value: "complexity", short: "complexity", word: "complexity and change risk", label: "Complexity and change risk", group: "design", observed: true, from: "2.12", about: "A function over cyclomatic complexity 10, or with a CRAP score of 30 or more (complex and little tested)." },
  { id: "hotspot", channel: "glyph", value: "hotspot", short: "hotspot", word: "hotspot", label: "Hotspot", group: "design", observed: true, from: "2.12", about: "A file that is both complex and changed often in the range." },
  { id: "observed", channel: "glyph-fill", value: "sc-obs", word: "observed", mark: "Filled: observed", from: "2.12" },
  { id: "likely", channel: "glyph-fill", value: "sc-lik", word: "likely", mark: "hollow: likely", from: "2.12" },
  { id: "unmeasured", channel: "hatch", value: "hx-none", word: "not measured", mark: "Not measured", from: "2.12" },
  { id: "selected", channel: "ring", value: "hx-sel", word: "selected", mark: "Ringed: selected", from: "2.12" },
  { id: "filtered", channel: "opacity", value: "hx-dim", word: "filtered", mark: "Faded: filtered out", from: "2.12" },
  { id: "tdd", channel: "glyph", value: "tdd", short: "TDD", word: "test-first broken", label: "Test-first broken", group: "tdd", observed: false, from: "2.13", about: "A commit that changed source without a test (read from git: likely), or code a session wrote before its test (a guardrail saw it: observed)." },
  { id: "temporal", channel: "glyph", value: "temporal", short: "temporal", word: "temporal coupling", label: "Temporal coupling", group: "design", observed: true, from: "2.14", waits: "its detector" },
  { id: "changed", channel: "outline", value: "hx-chg", word: "changed in range", mark: "Changed in range", from: "2.13" },
  { id: "gone", channel: "outline", value: "hx-gone", word: "removed in range", mark: "Removed in range", from: "2.13" },
  { id: "later", channel: "outline", value: "hx-later", word: "not yet added", mark: "Not yet added", from: "2.13" },
  { id: "renamed", channel: "arrow", value: "hx-ren", word: "renamed from", mark: "Renamed from", from: "2.13" },
  { id: "new", channel: "pip", value: "hx-pip", word: "new in range", mark: "New in range", from: "2.13" },
  { id: "fixed", channel: "check", value: "sc-g-fixed", word: "fixed in range", mark: "Fixed", from: "2.13" },
  { id: "touched", channel: "tick", value: "hx-tick", word: "changed at this step", mark: "Ticked: changed at this step", from: "2.13" },
  { id: "muted", channel: "slash", value: "sc-muted", word: "muted", mark: "Muted", from: "2.13" },
  // 2.14's kinds (ARCH-36, ARCH-37): a 1 px inner keyline inset 4 px, one dash pattern each, never the outer stroke or
  // the ring. An entity's kind, then each DDD role a type's methods carry.
  ...[
    ["endpoint", "endpoint", "Endpoint", "6 3"],
    ["table", "table", "Table", "1 0"],
    ["column", "column", "Column", "2 2"],
    ["aggregate-root", "aggregate root", "Aggregate root", "8 2 2 2"],
    ["entity", "entity", "Entity", "4 2"],
    ["value-object", "value object", "Value object", "1 3"],
    ["repository", "repository", "Repository", "6 2 1 2"],
    ["domain-service", "domain service", "Domain service", "3 3 1 3"],
    ["application-service", "application service", "Application service", "10 3"],
  ].map(([id, word, label, dash]) => ({ id, channel: "keyline", value: `hx-k-${id}`, word, label, dash, from: "2.14" })),
  // 2.15's Infra kinds (ARCH-41): an Infra file, and the jobs, stages, services and resources it holds.
  ...[
    ["infra-file", "infra file", "Infra file", "12 2"],
    ["job", "CI job", "CI job", "5 1"],
    ["stage", "Docker stage", "Docker stage", "3 1 1 1"],
    ["service", "compose service", "Compose service", "2 1"],
    ["resource", "Terraform resource", "Terraform resource", "7 2 1 2 1 2"],
  ].map(([id, word, label, dash]) => ({ id, channel: "keyline", value: `hx-k-${id}`, word, label, dash, from: "2.15" })),
];

/** The legend's family headings, in order; SOLID's O is a summary number only, never painted. */
export const HX_GROUPS = [
  { id: "tdd", label: "TDD" },
  { id: "solid", label: "SOLID", note: "O: summary only (the share of new code in new files), never painted." },
  { id: "design", label: "Good design" },
];

/** The families in glyph order: the legend's headings in order, then each heading's families as the table lists them (TDD, S, L, I, D, cycles, complexity, hotspot, temporal). */
const HX_GLYPH_ORDER = HX_GROUPS.flatMap((g) => HX_LEGEND.filter((e) => e.channel === "glyph" && e.group === g.id));

/**
 * The family count strip (ARCH-22) of a set of flags (a module's files'): one segment per family with a count, in
 * glyph order, so at most 9: { family, short, n (its files), observed (any of them observed) }; a muted flag isn't painted.
 */
export function hxStrip(flags) {
  return HX_GLYPH_ORDER.map((e) => {
    const xs = flags.filter((x) => x.family === e.value && !x.muted);
    return xs.length ? { family: e.value, short: e.short, n: xs.length, observed: xs.some((x) => x.observed) } : null;
  }).filter(Boolean);
}
/** Each segment's words ("TDD 4"), in order. */
export const hxStripWords = (segs) => segs.map((x) => `${x.short} ${fmtNum(x.n)}`);

/** A release's number, for ordering ("2.12" after "2.9"). */
const hxRel = (v) => v.split(".").reduce((n, x) => n * 1000 + Number(x), 0);
/** The entries a release draws: those from it and before. */
export const hxEntries = (release) => HX_LEGEND.filter((e) => hxRel(e.from) <= hxRel(release));
/** The release the Map draws. */
export const HX_RELEASE = "2.14";
/** Each family's word, as a cell's name says it. */
export const HX_FAMILY_WORDS = Object.fromEntries(HX_LEGEND.filter((e) => e.channel === "glyph").map((e) => [e.value, e.word]));
/** The families this release draws, in the legend's order: none that still waits for what finds it (temporal coupling, its detector). */
export const HX_FAMILIES = hxEntries(HX_RELEASE).filter((e) => e.channel === "glyph" && !e.waits);
/** The words the legend shows a mark with (observed, likely, unmeasured, selected, filtered; in History changed, gone, later, renamed, new, fixed). */
export const hxMark = (id) => HX_LEGEND.find((e) => e.id === id).mark;
/** The kinds (2.14), in the Kinds legend's order: entities' first, then the DDD roles. */
export const HX_KINDS = HX_LEGEND.filter((e) => e.channel === "keyline");
/** A node's kind entry id: its type's DDD role when it has one an entry names, else its own kind when an entry names it; null for none. */
export function hxKeyline(node) {
  const id = node.role ? node.role.role : node.kind;
  return HX_KINDS.some((e) => e.id === id) ? id : null;
}
/** A role's words in a name or the legend: its word, "(likely)" when folder and name conventions alone give it. */
export const hxRoleWords = (role, word) => `${word}${role.confidence === "likely" ? " (likely)" : ""}`;
/** A node's flags in words, each family's with observed or likely, and muted (ARCH-31) ("" with none): one wording for names and tables. */
export const hxFlagWords = (flags) => flags.map((x) => `${HX_FAMILY_WORDS[x.family] ?? x.family} (${x.observed ? "observed" : "likely"}${x.muted ? ", muted" : ""})`).join(", ");

/** How much each family weighs in a file's severity: an observed flag whole, a likely one half. */
const HX_WEIGHTS = { cycles: 2, coupling: 2, hotspot: 2, complexity: 1, solid: 1 };
/** A file's severity from its flags: 0 (none), then 1 to 4 as their weight passes 1, 2 and 3; a muted flag weighs nothing (ARCH-31). */
export function hxSeverity(flags) {
  const w = flags.reduce((t, f) => t + (f.muted ? 0 : (HX_WEIGHTS[f.family] ?? 1) * (f.observed ? 1 : 0.5)), 0);
  return w === 0 ? 0 : w <= 1 ? 1 : w <= 2 ? 2 : w <= 3 ? 3 : 4;
}

/** A share of the most, in five steps. */
const hxShare = (n, max) => (max ? Math.min(4, Math.floor((n / max) * 5)) : 0);
/** Whether a node has a figure for a Colour by: a function or method only for those in its `measures`, a file for all. */
const hxMeasured = (colour, f) => !f.measures || f.measures.includes(colour);
/** A file's or module's figure is its most complex function's; a function's is its own. */
const hxMax = (f) => (f.kind === "method" || f.kind === "function" ? "" : "max ");

/**
 * One entry per Colour by (pics.js COLOURS, in order): its five steps in words, calm first (null for Who wrote
 * it, whose legend is the products present), its word in a sentence, a node's class (tone: hx-s0 to hx-s4,
 * hx-none for not measured, or for Who wrote it hx-w0 for no AI mark, hx-w1… a product's slot, hx-wx another) and
 * its figure in words (value; Flags says its severity, and nothing when it has none).
 */
export const HX_COLOURS = {
  flags: { ramp: HX_SEV_WORDS, word: "flags", tone: (f) => (!f.scanned && !f.flags.length ? "hx-none" : `hx-s${hxSeverity(f.flags)}`), value: (f) => (f.flags.some((x) => !x.muted) ? HX_SEV_WORDS[hxSeverity(f.flags)] : null) },
  complexity: {
    ramp: ["5 or less", "6 to 10", "11 to 20", "21 to 40", "Over 40"], word: "complexity",
    tone: (f) => (f.complexity == null ? "hx-none" : `hx-s${[5, 10, 20, 40].filter((t) => f.complexity > t).length}`),
    value: (f) => (f.complexity == null ? "max complexity not measured" : `${hxMax(f)}complexity ${fmtNum(f.complexity)}`),
  },
  churn: { ramp: ["Least", "Some", "More", "Much", "Most"], word: "churn", tone: (f, all) => `hx-s${hxShare(f.churn, Math.max(0, ...all.map((x) => x.churn)))}`, value: (f) => `churn ${fmtCount(f.churn, "line")}` },
  coverage: {
    ramp: ["90% or more", "80 to 89%", "60 to 79%", "40 to 59%", "Under 40%"], word: "coverage",
    tone: (f) => (f.coverage == null ? "hx-none" : `hx-s${[0.9, 0.8, 0.6, 0.4].filter((t) => f.coverage < t).length}`),
    value: (f) => (f.coverage == null ? "coverage not measured" : `coverage ${fmtPct(f.coverage)}`),
  },
  size: {
    ramp: ["Smallest", "Small", "Medium", "Large", "Largest"], word: "size",
    tone: (f, all) => (f.nloc == null ? "hx-none" : `hx-s${hxShare(f.nloc, Math.max(0, ...all.map((x) => x.nloc ?? 0)))}`),
    value: (f) => (f.nloc == null ? "size not measured" : fmtCount(f.nloc, "code line")),
  },
  who: {
    ramp: null, word: "who wrote it",
    tone: (f) => (f.who == null ? "hx-w0" : PRODUCT_ORDER.includes(f.who) ? `hx-w${PRODUCT_ORDER.indexOf(f.who) + 1}` : "hx-wx"),
    value: (f) => (f.who ? `last changed by ${productLabel(f.who)}` : "no AI mark on its last change"),
  },
};
/** Each Colour by's five steps, in words, calm first (Who wrote it has none). */
export const HX_RAMPS = Object.fromEntries(Object.entries(HX_COLOURS).filter(([, c]) => c.ramp).map(([k, c]) => [k, c.ramp]));
/** A Colour by's entry; an unknown one is Flags. */
const hxColour = (colour) => HX_COLOURS[colour] ?? HX_COLOURS.flags;

/** A node's class under a Colour by (see HX_COLOURS), hx-none when it has no figure for it. */
export const hxTone = (colour, f, all) => (hxMeasured(colour, f) ? hxColour(colour).tone(f, all) : "hx-none");

/** A node's figure under a Colour by, in words. */
const hxValue = (colour, f) => (hxMeasured(colour, f) ? hxColour(colour).value(f) : `${hxColour(colour).word} not measured`);

/** Whether a legend filter (only=: a family, or new) leaves a file or function out. */
export const hxOut = (f, only) => !!only && !f.flags.some((x) => (only === "new" ? x.new : x.family === only));
/**
 * Each change a file can have in (A, playhead], by the map answer's kind (MapChange): the legend entry its outer stroke
 * is (outline: changed, a dashed ghost gone, dotted later), whether an arrow points from its old place, and its words,
 * the one wording the cell's name and the panel say. A new kind is a row here.
 */
export const HX_CHANGES = {
  modified: { outline: "changed", words: () => ["changed in range"] },
  added: { outline: "changed", words: () => ["added in range"] },
  renamed: { outline: "changed", arrow: true, words: (c) => [`renamed from ${c.from}`] },
  removed: { outline: "gone", words: () => ["removed in range"] },
  moved: { outline: "gone", words: (c) => ["removed in range", `renamed to ${c.to}`] },
  later: { outline: "later", words: () => ["not yet added"] },
};
/** A change's outer stroke: its outline entry's class. */
export const hxStroke = (change) => HX_LEGEND.find((e) => e.id === HX_CHANGES[change].outline).value;
/** A file's change in (A, playhead], in words (none without one). */
export const hxChangeWords = (c) => (c.change ? HX_CHANGES[c.change].words(c) : []);

/**
 * Every node's accessible name (UX-23), one function for all: its name (a file's path, a module's, a function's
 * Owner.name label) and kind, then for a module its files, how many are flagged with each family's count (a module
 * has no Colour by fill of its own, so no figure) and how many are too small to draw; for a file, function or entity (its kind
 * word: endpoint, table, column) a method's DDD role (2.14), the Colour by's figure, each flag (observed or likely), not measured by the scan;
 * then filtered out (opts.only, a family) or selected (opts.sel, its path).
 */
export function hxNodeName(f, colour, opts = {}) {
  const sel = opts.sel === f.path ? "selected" : null;
  // An entity root (ARCH-36): its name and what it holds.
  if (f.kind === "root") return `${f.label}, root: ${[f.holds, sel].filter(Boolean).join(", ")}`;
  if (f.kind === "module") {
    // A module has no fill of its own: its files are coloured. Its name counts each family they hold instead.
    const fams = Object.keys(HX_FAMILY_WORDS).map((fam) => {
      const xs = f.flags.filter((x) => x.family === fam);
      return xs.length ? `${HX_FAMILY_WORDS[fam]} ${fmtNum(xs.length)} (${xs.some((x) => x.observed) ? "observed" : "likely"})` : null;
    }).filter(Boolean);
    const parts = [`${fmtNum(f.files)} ${f.files === 1 ? "file" : "files"}`, `${fmtNum(f.flagged)} flagged${fams.length ? `: ${fams.join(", ")}` : ""}`, f.hidden ? `${fmtNum(f.hidden)} too small to draw` : null, sel];
    return `${f.path}, module: ${parts.filter(Boolean).join(", ")}`;
  }
  const n = f.flags.length;
  const flags = n ? `${n} ${n === 1 ? "flag" : "flags"}: ${hxFlagWords(f.flags)}` : "no flags";
  const out = hxOut(f, opts.only) ? `filtered out: only ${opts.only === "new" ? "new in range" : HX_FAMILY_WORDS[opts.only]} shown` : null;
  const fresh = f.flags.filter((x) => x.new).length;
  const kind = f.role ? hxKeyline(f) : null;
  const role = kind ? hxRoleWords(f.role, HX_KINDS.find((e) => e.id === kind).word) : null;
  const parts = [role, ...hxChangeWords(f), hxValue(colour, f), flags, fresh ? `${fmtNum(fresh)} new in range` : null, f.fixed ? `${fmtNum(f.fixed)} fixed in range` : null, f.touched ? "changed at this step" : null, f.scanned === false ? "not measured by the scan" : null, out, sel];
  // A kind the Kinds legend names is said by its word (an infra file, a Docker stage); any other as it is.
  const word = HX_KINDS.find((e) => e.id === f.kind)?.word ?? f.kind ?? "file";
  return `${f.label ?? f.path}, ${word}: ${parts.filter(Boolean).join(", ")}`;
}
