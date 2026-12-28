// Charts and tables that scroll sideways (UI-13, UX-4), in every design. A chart is never narrower than
// its viewBox (chart text stays 11 px) and a table keeps its columns, so on a phone either can be wider
// than its box and scroll inside it. While it is wider, the box is a named region a keyboard can focus
// and scroll: role="region", aria-label "<what it shows>, scrolls sideways", tabindex="0" (the focus ring
// is the shell's [data-sx] rule). Once it fits (a wider window, a desktop) it is no tab stop and reads as
// it was drawn, so a desktop's Tab order carries no stops that scroll nothing. One watcher serves every
// renderer: none of them has to know the width it will be shown at.

/** The boxes that scroll sideways when their content is wider. */
export const SCROLLERS = ".chart, .ltbl, .tbl, .why-chart, .pr-chart, .pr-trend, .tl, .mx-items-wrap";
const SUFFIX = ", scrolls sideways";
const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
/** The role and name a box was drawn with, kept while it is marked ([role, aria-label], each null when none). */
const drawn = (el) => (el.hasAttribute("data-sx") ? JSON.parse(el.getAttribute("data-sx")) : [el.getAttribute("role"), el.getAttribute("aria-label")]);

/** What a box shows: its own name as drawn, its table's caption or its chart's label, the nearest heading before it, its section's heading, else Chart or Table. */
export function scrollerName(el) {
  const own = clean(drawn(el)[1]);
  if (own) return own;
  const inner = el.querySelector("caption, :scope > svg[aria-label]");
  const shows = clean(inner && (inner.tagName === "CAPTION" ? inner.textContent : inner.getAttribute("aria-label")));
  if (shows) return shows;
  let head = null;
  for (let s = el.previousElementSibling; s && !head; s = s.previousElementSibling) if (/^H[2-4]$/.test(s.tagName)) head = s;
  head ??= el.closest("section")?.querySelector("h2, h3");
  return clean(head?.textContent) || (el.querySelector("table") ? "Table" : "Chart");
}

const put = (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
const back = (el, k, v) => (v == null ? el.removeAttribute(k) : el.setAttribute(k, v));

/** Marks a box a named tab stop while its content is wider than it, and puts it back as drawn once it fits. A box with its own tab stop is left alone. */
export function markScroller(el) {
  const marked = el.hasAttribute("data-sx");
  if (!marked && el.hasAttribute("tabindex")) return;
  if (el.scrollWidth > el.clientWidth) {
    if (!marked) el.setAttribute("data-sx", JSON.stringify(drawn(el)));
    put(el, "aria-label", `${scrollerName(el)}${SUFFIX}`);
    put(el, "role", "region");
    put(el, "tabindex", "0");
  } else if (marked) {
    const [role, label] = drawn(el);
    back(el, "role", role);
    back(el, "aria-label", label);
    el.removeAttribute("tabindex");
    el.removeAttribute("data-sx");
  }
}

/**
 * Watches the page's boxes: each is read as soon as a render puts it on the page or changes its content
 * in place (the observer runs straight after the render's script, before the page is painted or read,
 * so a fresh box is never an unnamed scroller), and again whenever it resizes (the window, a panel opening or closing); a box that leaves
 * the page is let go. Only attributes are written, so the childList observer never hears itself.
 * Returns a function that stops watching.
 */
export function watchScrollers(doc, win) {
  const ro = new win.ResizeObserver((entries) => { for (const e of entries) markScroller(e.target); });
  const each = (node, f) => {
    if (node.nodeType !== 1) return;
    if (node.matches(SCROLLERS)) f(node);
    for (const el of node.querySelectorAll(SCROLLERS)) f(el);
  };
  const watch = (el) => { ro.observe(el); markScroller(el); };
  const mo = new win.MutationObserver((recs) => {
    for (const r of recs) {
      for (const n of r.removedNodes) each(n, (el) => ro.unobserve(el));
      for (const n of r.addedNodes) each(n, watch);
      const box = r.target.closest(SCROLLERS);
      if (box) markScroller(box);
    }
  });
  each(doc.body, watch);
  mo.observe(doc.body, { childList: true, subtree: true });
  return () => { mo.disconnect(); ro.disconnect(); };
}
