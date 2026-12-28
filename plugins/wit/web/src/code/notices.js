// The merge notice (UX-24, UI-34): in 2.12 the Quality tab became Code › Tests and the import graph
// the Dependencies View. It is a panel line above the headline with a Dismiss button, never a toast
// or a live region: a link from before the merge shows it once on arrival, and someone upgrading
// sees it on the Code tab until they dismiss it. Someone new, with nothing from before 2.12, never does.

import { PIC_DEFAULT, PICS } from "./pics.js";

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
 * Whether the page shows the notice: on arrival by a legacy link (`legacyFrom`, whatever 2.12's
 * standing; a 2.16 link only until 2.16's notice is dismissed), and on the Code tab while it is owed.
 * @param {{ legacyFrom?: string | null, view: string, standing: string, dismissed216?: boolean }} s
 */
export const mergeShown = (s) => (!!s.legacyFrom && !(s.dismissed216 && Object.hasOwn(MERGE_216, s.legacyFrom))) || (s.view === "code" && s.standing === "owed");

/** Where 2.16's notice is dismissed ("1") or its standing kept ("owed", "new"): apart from 2.12's, so someone who dismissed that one still sees this. */
export const MERGE_KEY_216 = "wit-merge-notice-216";
/**
 * Where this browser stands with 2.16's line (§6), from what it kept: "seen" once dismissed, "owed" for anyone
 * who kept a setting (2.12's standing, which every page since 2.12 saves, or one from before), "new" otherwise.
 * The page saves the standing it found, as it does 2.12's, so someone new stays new.
 * @param {(key: string) => string | null} get
 */
export function merge216Standing(get) {
  const v = get(MERGE_KEY_216);
  if (v === "owed" || v === "new") return v;
  if (v != null) return "seen";
  return get(MERGE_KEY) != null || MERGE_BEFORE.some((k) => get(k) != null) ? "owed" : "new";
}
/** Flow's variant (FLOW-14, 2.16): an old #flow or #delivery link says where the page went. */
export const FLOW_TEXT = "You opened Flow; it's Code › Delivery now";
/** Discover's variant (2.16 §6): an old #discover link lands on Improvements › Next. */
export const DISCOVER_TEXT = "You opened Discover; it's Improvements › Next now";
/** A page's link: its view, and its View unless the view's default. */
const pageHref = (view, pic = null) => `#${view}${pic && pic !== PIC_DEFAULT[view] ? `?pic=${pic}` : ""}`;
/** A View's name: "Practices › Tools". */
const viewLabel = (view, pic) => `${view[0].toUpperCase()}${view.slice(1)} › ${PICS[view].find((p) => p.key === pic).label}`;
/** A View's name as a link to it. */
const viewLink = (view, pic) => `<a href="${pageHref(view, pic)}">${viewLabel(view, pic)}</a>`;
/**
 * 2.16's line for someone upgrading (§6): the three moves, each a link to where the tab went, and where the Timeline
 * and Right now went. On Practices it names the Views besides Tools (By practice, Products and Machine).
 * @param {string | null} [view] the page it is shown on
 */
export function movesText(view = null) {
  const tools = viewLink("practices", "tools");
  const [next, delivery] = [viewLink("improvements", "next"), viewLink("code", "delivery")];
  if (view === "practices") return `Setup is ${tools} now, with the Timeline; the other Views are ${otherViews("tools")}. Discover is ${next} and Flow is ${delivery}`;
  return `Wit has seven tabs now: Setup is ${tools}, with the Timeline; Discover is ${next}; Flow is ${delivery}; what's running right now is on <a href="${pageHref("overview")}">Overview</a>`;
}
/**
 * 2.16's Practices moves (2.16 §6), by the old tab a link named: what the notice says first, and the
 * Practices View that tab became (Setup, and its process and live links, Tools; Resources Machine).
 */
const PRACTICES_MOVES = {
  setup: { said: "You opened Setup; it's Practices › Tools now", home: "tools" },
  process: { said: "You opened Setup; it's Practices › Tools now", home: "tools" },
  live: { said: "You opened Setup's Running now; what's running is on Overview, and the Timeline is in Practices › Tools now", home: "tools" },
  resources: { said: "You opened Resources; it's Practices › Machine now", home: "machine" },
};
/** "a, b and c". */
const andList = (xs) => `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
/** The Practices View `pic`, or none. */
const practicesPic = (pic) => PICS.practices.find((p) => p.key === pic);
/** The Practices Views other than `pic`, by label, in the Views' order. */
const otherViews = (pic) => andList(PICS.practices.filter((p) => p.key !== pic).map((p) => p.label));
/**
 * A Practices move's words for a link that landed on `pic`: on the old tab's View, the Views it didn't
 * open; on another (the View of a metric the link named), that View, then the Views it didn't open.
 */
const practicesText = (m, pic) =>
  `${m.said}. ${pic === m.home ? "The other Views are" : `The metric it named is on Practices › ${practicesPic(pic).label}; the other Views are`} ${otherViews(pic)}`;
/**
 * 2.16's variants, by the old tab a link named, for a link that landed on that tab's own View: Setup
 * (and its process and live links) is Practices › Tools, Resources is Practices › Machine, each naming
 * the Practices Views it didn't open; Flow (and the Delivery tab before it) is Code › Delivery (FLOW-14).
 */
export const MERGE_216 = {
  ...Object.fromEntries(Object.entries(PRACTICES_MOVES).map(([from, m]) => [from, practicesText(m, m.home)])),
  flow: FLOW_TEXT,
  delivery: FLOW_TEXT,
  discover: DISCOVER_TEXT,
};
/**
 * The notice's words for an arrival from `from` (an old tab), else 2.12's. A Practices move that landed
 * on another Practices View than its tab's (`pic`: the View of a metric the link named) says which.
 * @param {string | null | undefined} from
 * @param {string | null} [pic]
 */
export const mergeText = (from, pic = null) =>
  from && Object.hasOwn(PRACTICES_MOVES, from) && practicesPic(pic) ? practicesText(PRACTICES_MOVES[from], pic)
    : from === "discover" && pic && pic !== "next" && PICS.improvements.some((p) => p.key === pic) ? `${DISCOVER_TEXT}. The metric it named is on ${viewLabel("improvements", pic)}`
      : from && Object.hasOwn(MERGE_216, from) ? MERGE_216[from] : MERGE_TEXT;
/**
 * History's disclosure (ARCH-25, 2.13): what Wit reads and when, and how far it may grow, from the commits History
 * counts (20 KB each, PERF-8's 20 MB per 1,000; never under 1 MB); before it has counted them, no size.
 * @param {string | null} [pic] the View the page landed on
 */
export function hxDisclosure(commits) {
  const size = commits == null ? "" : `, up to ~${Math.max(1, Math.round(commits * 0.02))} MB`;
  return `Reading this release's changes now at low priority; the rest of history only when you open History${size}. To read only the ranges you open, set "history": {"background": false} in wit.json.`;
}

/**
 * The first-visit card's lines (UX-24): the merge words where mergeShown says (with the old tab a link named,
 * `from`, for 2.16's variants), 2.16's line (`moves`) on a page with no other merge words while someone upgrading owes it (`standing216`),
 * and History's disclosure on the Code tab until the card is dismissed (someone new sees it too, alone); none when neither.
 * @param {{ legacyFrom?: string | null, view: string, standing: string, dismissed216?: boolean, standing216?: string }} s
 */
export function firstVisit(s) {
  const card = { merge: mergeShown(s), disclosure: s.view === "code" && s.standing !== "seen", from: s.legacyFrom ?? null };
  // 2.16's line (§6) for someone upgrading, on every page until dismissed, where the page owes no other merge words:
  // an old link's own words (2.12's or 2.16's) and 2.12's Code words come first, each dismissed under its own key.
  if (s.standing216 === "owed" && !card.merge) Object.assign(card, { merge: true, moves: true });
  return card.merge || card.disclosure ? card : null;
}

/**
 * The card: the merge words (or, for someone new, the disclosure alone), the disclosure as a sub-line, and a Dismiss
 * button (shell.html's merge-dismiss saves the standing, under 2.16's key for 2.16's variants and line). o { merge,
 * disclosure (its text, or none), from (the old tab a link named, or none), pic (the View the page landed on),
 * moves (2.16's line is owed), view (the page's view, for the line's Practices words) }.
 * @param {{ merge?: boolean, disclosure?: string | null, from?: string | null, pic?: string | null, moves?: boolean, view?: string | null }} [o]
 */
export function mergeNotice({ merge = true, disclosure = null, from = null, pic = null, moves = false, view = null } = {}) {
  const sub = disclosure ? ` <span class="first-visit-sub">${disclosure.replace(/"/g, "&quot;")}</span>` : "";
  const own = !!from && Object.hasOwn(MERGE_216, from);
  const lines = moves && !own;
  const words = merge ? `<span class="merge-notice-t">${lines ? movesText(view) : mergeText(from, pic)}.</span>` : "";
  const key = merge && (own || lines) ? ` data-key="${MERGE_KEY_216}"` : "";
  return `<p class="${merge ? "merge-notice" : "first-visit"}">${words}${sub} <button type="button" class="btn" data-act="merge-dismiss"${key}>Dismiss<span class="sr"> the notice</span></button></p>`;
}
