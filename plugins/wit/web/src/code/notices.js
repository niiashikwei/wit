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

/** The notice: its words and a Dismiss button (shell.html's merge-dismiss saves the standing). */
export const mergeNotice = () => `<p class="merge-notice"><span class="merge-notice-t">${MERGE_TEXT}.</span> <button type="button" class="btn" data-act="merge-dismiss">Dismiss<span class="sr"> the notice</span></button></p>`;
