// Three designs from 2.12 (UX-29): Bleach, Stormlight and Hybrid were removed. A link or a saved choice
// that names one opens Classic (paradigms/index.js removedFrom), and the page it lands on says so once:
// a panel line above the headline with a Dismiss button, never a toast or a live region.
import { esc } from "../format.js";

/** The removed designs: each id a link or a saved choice may still name, with the name the notice gives it. */
export const REMOVED_DESIGNS = { bleach: "Bleach", stormlight: "Stormlight", hybrid: "Hybrid" };
/** Where the notice's dismissal is kept: "1" once dismissed, and then it never shows again. */
export const DESIGN_NOTICE_KEY = "wit-design-notice";
/** Whether an id names a removed design. */
export const isRemoved = (id) => typeof id === "string" && Object.hasOwn(REMOVED_DESIGNS, id);
/**
 * The removed design whose notice the page owes: the one it was asked for, unless the notice was
 * dismissed (`get(key)` is the saved value or null); else null.
 * @param {string | null | undefined} id
 * @param {(key: string) => string | null} get
 */
export const removedOwed = (id, get) => (isRemoved(id) && get(DESIGN_NOTICE_KEY) !== "1" ? id : null);
/** The notice's words for a removed design. */
export const removedText = (id) => `${REMOVED_DESIGNS[id]} was removed in Wit 2.12, so this is Classic`;
/** The notice: its words and a Dismiss button (shell.html's design-dismiss stores the dismissal). */
export const removedNotice = (id) => `<p class="design-notice"><span class="design-notice-t">${esc(removedText(id))}.</span> <button type="button" class="btn" data-act="design-dismiss">Dismiss<span class="sr"> the notice</span></button></p>`;
