/**
 * Dev only (not shipped): the scripted snapshot diff's logic (2.16 §8). A page 2.16 didn't merge (Cost, the Coach
 * and the Code tab's Map, Dependencies, Matrix and Tests) may change, against its pin before 2.16, only by the
 * removed tabs (Setup, Flow, Discover gone from the tab list) and its links retargeted to their new homes, besides
 * the 2.16 changes every page carries, each named here: the h1 naming the View (§6), Code's Delivery View in its
 * Views nav (FLOW-14) and the cost chip's "since start" (BUD-13). Everything else is unexplained.
 */

/** The pages 2.16 merged or rebuilt: what their snapshots say changed by design, so the diff doesn't judge them. */
export const MERGED_PAGES = new Set(["overview", "practices", "practices-cards", "practices-tools", "practices-products", "practices-machine", "improvements", "improvements-next", "improvements-trials", "improvements-guardrails", "improvements-catalogue", "code-delivery", "glossary", "setup", "flow", "discover"]);
/** A snapshot file's page: "classic-code-tests-main.yml" is "code-tests". */
export const pageOf = (file: string) => file.replace(/\.yml$/, "").replace(/^[a-z]+-/, "").replace(/-(header|main)$/, "");

/** The tabs 2.16 removed, as a tab list line names them. */
const REMOVED_TAB = /^\s*- tab "(Setup|Flow|Discover)"$/;
/** Each old link's words or address, and what it reads now: applied to the old pin before the lines are compared. */
const RETARGETS: [RegExp, string][] = [
  [/"#flow(?:\?([^"]*))?"/g, '"#code?$1&pic=delivery"'],
  [/See it over time in Flow/g, "See delivery"],
  [/"#setup"/g, '"#practices?pic=tools"'],
  [/"#discover"/g, '"#improvements"'],
  [/- link "Flow":$/, '- link "Delivery":'],
  [/- link "Setup":$/, '- link "Practices › Tools":'],
  [/- link "Discover":$/, '- link "Improvements":'],
];
/** A retargeted line, tidied: "#code?&pic=delivery" (an old link with no query) is "#code?pic=delivery". */
const retarget = (l: string) => RETARGETS.reduce((x, [from, to]) => x.replace(from, to), l).replace("#code?&pic=", "#code?pic=");

/** The 2.16 changes every page carries, each a line on either side (old, new) that may differ for its own reason. */
const NAMED: { old?: RegExp; now?: RegExp }[] = [
  // BUD-13: the cost chip names Wit's cost since the project began.
  { old: /^\s*- 'button "Wit''s own tokens:/, now: /^\s*- 'button "Wit cost: .*since .* start/ },
  // 2.16 §6: Classic's h1 names the View on a tab with Views.
  { old: /^\s*- heading "Code" \[level=1\]$/, now: /^\s*- heading "Code › [A-Z][a-z]+" \[level=1\]$/ },
  // FLOW-14: Delivery, Code's fifth View, in its Views nav.
  { now: /^\s*- link "Delivery":$/ },
  { now: /^\s*- \/url: "#code\?(paradigm=[a-z]+&)?pic=delivery"$/ },
  // UX-12: Matrix's gauge counts the views from VIEWS ("The seven views").
  { old: /^\s*- 'button "Mainframe : The ten views"'$/, now: /^\s*- 'button "Mainframe : The seven views"'$/ },
  // 2.15's lines that r215-3's pins never took (its lane didn't run the browser): Dependencies' Layers nav (ARCH-39)
  // and the Map's legend counting Infra's kinds (ARCH-41).
  { now: /^\s*- navigation "Layers":$/ },
  { now: /^\s*- link "By (import|role)":$/ },
  { now: /^\s*- \/url: "#code\?(paradigm=[a-z]+&)?pic=deps(&layers=role)?"$/ },
  { old: /^\s*- paragraph: \d+ more kinds, none here$/, now: /^\s*- paragraph: \d+ more kinds, none here$/ },
];

/** The lines in both, in order (a longest common subsequence's), as index pairs. */
function common(a: string[], b: string[]): [number, number][] {
  const n = a.length, m = b.length;
  const t = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] === b[j]) { out.push([i, j]); i++; j++; } else if (t[i + 1]![j]! >= t[i]![j + 1]!) i++; else j++;
  }
  return out;
}

/** What changed between an old pin and today's, sorted: the removed tabs, the retargeted lines, the named 2.16 changes and the rest. */
export function snapshotDiff(old: string, now: string) {
  const removedTabs: string[] = [];
  const a = old.split("\n").filter((l) => { const m = REMOVED_TAB.exec(l); if (m) removedTabs.push(m[1]!); return !m; });
  const retargetedOld = a.map(retarget);
  const retargeted = retargetedOld.filter((l, i) => l !== a[i]).length;
  const b = now.split("\n");
  const pairs = common(retargetedOld, b);
  const [ka, kb] = [new Set(pairs.map(([i]) => i)), new Set(pairs.map(([, j]) => j))];
  let named = 0;
  const unexplained: string[] = [];
  retargetedOld.forEach((l, i) => { if (ka.has(i)) return; if (NAMED.some((x) => x.old?.test(l))) named++; else unexplained.push(`- ${a[i]}`); });
  b.forEach((l, j) => { if (kb.has(j)) return; if (NAMED.some((x) => x.now?.test(l))) named++; else unexplained.push(`+ ${l}`); });
  return { removedTabs, retargeted, named, unexplained };
}
