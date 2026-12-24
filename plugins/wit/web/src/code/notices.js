// The merge notice (UX-24, UI-34): in 2.12 the Quality tab became Code › Tests and the import graph
// the Dependencies View. It is a panel line above the headline with a Dismiss button, never a toast
// or a live region: a link from before the merge shows it once on arrival, and someone upgrading
// sees it on the Code tab until they dismiss it. Someone new, with nothing from before 2.12, never does.

/** Where the notice's standing is kept: "1" dismissed, "owed" someone upgrading, "new" nothing to tell. */
export const MERGE_KEY = "wit-merge-notice";
/** The notice's words, exactly. */
export const MERGE_TEXT = "Quality is now Code › Tests; the import graph is Dependencies";
/** Settings every page before 2.12 could have saved: any of them means someone is upgrading. */
const MERGE_BEFORE = ["wit-range", "wit-paradigm", "wit-tests-grouping", "wit-project", "wit-table", "wit-tasks-sort", "wit-dismissed", "wit-cov", "wit-tl-range", "wit-router-scenario"];

/**
 * Where this browser stands with the notice, from what it kept (`get(key)` is the saved value or
 * null): "seen" once dismissed, "owed" for someone upgrading (a setting from before 2.12 and no
 * standing yet), "new" otherwise. The page saves the standing it found, so new stays new.
 * @param {(key: string) => string | null} get
 */
export function mergeStanding(get) {
  const v = get(MERGE_KEY);
  if (v === "owed" || v === "new") return v;
  if (v != null) return "seen";
  return MERGE_BEFORE.some((k) => get(k) != null) ? "owed" : "new";
}

/**
 * Whether the page shows the notice: on arrival by a legacy link (`legacyFrom`, whatever the
 * standing), and on the Code tab while it is owed.
 * @param {{ legacyFrom?: string | null, view: string, standing: string }} s
 */
export const mergeShown = (s) => !!s.legacyFrom || (s.view === "code" && s.standing === "owed");

/**
 * History's disclosure (ARCH-25, 2.13): what Wit reads and when, and how far it may grow, from the commits History
 * counts (20 KB each, PERF-8's 20 MB per 1,000; never under 1 MB); before it has counted them, no size.
 */
export function hxDisclosure(commits) {
  const size = commits == null ? "" : `, up to ~${Math.max(1, Math.round(commits * 0.02))} MB`;
  return `Reading this release's changes now at low priority; the rest of history only when you open History${size}. To read only the ranges you open, set "history": {"background": false} in wit.json.`;
}

/**
 * The first-visit card's lines (UX-24): the merge words where mergeShown says, and History's disclosure on the
 * Code tab until the card is dismissed (someone new sees it too, alone); none when neither.
 * @param {{ legacyFrom?: string | null, view: string, standing: string }} s
 */
export function firstVisit(s) {
  const card = { merge: mergeShown(s), disclosure: s.view === "code" && s.standing !== "seen" };
  return card.merge || card.disclosure ? card : null;
}

/**
 * The card: the merge words (or, for someone new, the disclosure alone), the disclosure as a sub-line, and a Dismiss
 * button (shell.html's merge-dismiss saves the standing). o { merge, disclosure (its text, or none) }.
 * @param {{ merge?: boolean, disclosure?: string | null }} [o]
 */
export function mergeNotice({ merge = true, disclosure = null } = {}) {
  const sub = disclosure ? ` <span class="first-visit-sub">${disclosure.replace(/"/g, "&quot;")}</span>` : "";
  const words = merge ? `<span class="merge-notice-t">${MERGE_TEXT}.</span>` : "";
  return `<p class="${merge ? "merge-notice" : "first-visit"}">${words}${sub} <button type="button" class="btn" data-act="merge-dismiss">Dismiss<span class="sr"> the notice</span></button></p>`;
}
