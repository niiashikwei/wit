// The Code tab's Views and the Map's colours (UI-34), in one list that nav.js (links, tools, ⌘K) and
// code/view.js (the View and Colour controls) both read. A leaf: it imports nothing.

/**
 * The Code tab's Views (`pic=` in the link; none is the Map), each with the tools its page reads, its
 * ⌘K line and the words that find it besides its name: the Map, Dependencies and Matrix draw
 * wit_codebase (and its scorecard wit_dora; the Map's churn hotspots wit_quality), Tests is what the
 * Quality tab was (so "quality" and "tests" find it).
 */
export const PICS = [
  { key: "map", label: "Map", tools: ["wit_codebase", "wit_dora", "wit_quality"], hint: "Every file sized by its code and coloured by a measure", aliases: "treemap hilbert files" },
  { key: "deps", label: "Dependencies", tools: ["wit_codebase", "wit_dora"], hint: "The modules and the imports between them", aliases: "dependency graph imports import modules" },
  { key: "matrix", label: "Matrix", tools: ["wit_codebase", "wit_dora"], hint: "Who imports whom, as a grid", aliases: "dependency matrix grid" },
  { key: "tests", label: "Tests", tools: ["wit_tests", "wit_quality", "wit_improvements"], hint: "Is it tested, and is quality holding?", aliases: "quality tests testing pyramid coverage flaky" },
];
/** The View a Code link with no `pic` opens, and the Map's colour with no `colour`. */
export const PIC_DEFAULT = "map";
export const COLOUR_DEFAULT = "flags";
/** What the Map can be coloured by (ARCH-22): Flags first, the scan's measures, then who wrote each file last. */
export const COLOURS = ["flags", "complexity", "churn", "coverage", "size", "who"];
/** Each colour's name on its link. */
export const COLOUR_LABELS = { flags: "Flags", complexity: "Complexity", churn: "Churn", coverage: "Coverage", size: "Size", who: "Who wrote it" };
/** The families the Map's legend filters by (`only=`), as 2.12 draws them. */
export const MAP_FAMILIES = ["solid", "coupling", "cycles", "complexity", "hotspot"];
/** What `only=` may name (2.13): every family the Map draws, History's test-first included, and new (a flag new, worse or reintroduced in the range). */
export const MAP_ONLY = ["tdd", ...MAP_FAMILIES, "new"];
