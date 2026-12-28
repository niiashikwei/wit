// Each view's Views (Code's since UI-34, Improvements' since 2.16) and the Map's colours, in one list that
// nav.js (links, tools, ⌘K) and the views' View controls read. A leaf: it imports nothing.

/**
 * Each view's Views (`pic=` in the link; none is the view's default), keyed by view (2.16, UI-35). Each
 * has the tools its page reads, its ⌘K line and the words that find it besides its name.
 * Code: the Map, Dependencies and Matrix draw wit_codebase (and its scorecard wit_dora; the Map's churn
 * hotspots wit_quality), Tests is what the Quality tab was (so "quality" and "tests" find it), Delivery
 * what the Flow tab was (wit_dora, wit_ci and wit_quality, FLOW-14).
 * Practices (2.16, what Setup was): By practice the cards with their own tools, Tools every hook, skill
 * and agent by scope with the Timeline, Products the AI products, Machine the machine and command times.
 * Improvements: Next is the briefing's changes ranked (Discover's home), Trials the trials, Guardrails
 * the rules at the latest report's commit with Held back, Catalogue needs, the scan and benchmarks.
 */
export const PICS = {
  code: [
    { key: "map", label: "Map", tools: ["wit_codebase", "wit_dora", "wit_quality"], hint: "Every file sized by its code and coloured by a measure", aliases: "treemap hilbert files" },
    { key: "deps", label: "Dependencies", tools: ["wit_codebase", "wit_dora"], hint: "The modules and the imports between them", aliases: "dependency graph imports import modules" },
    { key: "matrix", label: "Matrix", tools: ["wit_codebase", "wit_dora"], hint: "Who imports whom, as a grid", aliases: "dependency matrix grid" },
    { key: "tests", label: "Tests", tools: ["wit_tests", "wit_quality", "wit_improvements"], hint: "Is it tested, and is quality holding?", aliases: "quality tests testing pyramid coverage flaky" },
    // Flow's page since 2.16 (FLOW-14), so "flow" finds it.
    { key: "delivery", label: "Delivery", tools: ["wit_dora", "wit_ci", "wit_quality"], hint: "How fast and safely does code ship?", aliases: "flow deploys deploy dora delivery ci pipeline lead time releases waiting" },
  ],
  practices: [
    { key: "cards", label: "By practice", tools: ["wit_practices", "wit_router"], hint: "Is each practice on, and is it paying off?", aliases: "practice practices tdd coverage solid router switch your time rate hourly" },
    { key: "tools", label: "Tools", tools: ["wit_practices", "wit_overview", "wit_tokens", "wit_model_fit", "wit_discover"], hint: "Which tools need a look?", aliases: "setup process live timeline hooks hook skills skill agents agent rules mcp slow missed idle model fit orchestration" },
    { key: "products", label: "Products", tools: ["wit_products", "wit_what_changed"], hint: "Which AI product does better here?", aliases: "products product claude codex gemini aider copilot cursor what changed vendors" },
    { key: "machine", label: "Machine", tools: ["wit_resources"], hint: "Is this machine keeping up?", aliases: "resources machine cpu memory disk test build commands" },
  ],
  improvements: [
    { key: "next", label: "Next", tools: ["wit_briefing", "wit_improvements", "wit_actions", "wit_discover"], hint: "Which change is worth the most?", aliases: "discover recommendations recommend try switch drop remove backlog fix todo" },
    { key: "trials", label: "Trials", tools: ["wit_discover", "wit_improvements"], hint: "Did the changes I tried work?", aliases: "trial trials trying keep revert verdict experiment savings" },
    { key: "guardrails", label: "Guardrails", tools: ["wit_briefing", "wit_improvements", "wit_tests", "wit_discover"], hint: "Is anything getting worse?", aliases: "guardrail coverage held back small batch" },
    { key: "catalogue", label: "Catalogue", tools: ["wit_discover"], hint: "What does this project need, and what exists?", aliases: "catalog needs scan registries registry market mcp npm github bench benchmark benchmarks" },
  ],
};
/** The View a view's link with no `pic` opens. */
export const PIC_DEFAULT = { code: "map", practices: "cards", improvements: "next" };
/** A view's Views, or none. */
export const picsOf = (view) => (Object.hasOwn(PICS, view) ? PICS[view] : null);
/** The pic a view's page shows: the one named when it is that view's, else the view's default; none off a view with Views. */
export const picFor = (view, pic) => {
  const ps = picsOf(view);
  return ps ? (ps.some((p) => p.key === pic) ? pic : PIC_DEFAULT[view]) : null;
};
/** The Map's colour with no `colour`. */
export const COLOUR_DEFAULT = "flags";
/** What the Map can be coloured by (ARCH-22): Flags first, the scan's measures, then who wrote each file last. */
export const COLOURS = ["flags", "complexity", "churn", "coverage", "size", "who"];
/** Each colour's name on its link. */
export const COLOUR_LABELS = { flags: "Flags", complexity: "Complexity", churn: "Churn", coverage: "Coverage", size: "Size", who: "Who wrote it" };
/** The families the Map's legend filters by (`only=`): 2.12's, with SOLID's L and I from 2.14. */
export const MAP_FAMILIES = ["solid", "solid-l", "solid-i", "coupling", "cycles", "complexity", "hotspot"];
/** What `only=` may name (2.13): every family the Map draws, History's test-first included, and new (a flag new, worse or reintroduced in the range). */
export const MAP_ONLY = ["tdd", ...MAP_FAMILIES, "new"];
