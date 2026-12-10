// Samsara: a wheel (hub = the headline, six spokes = the views, outer ring = what changed over the
// range). STUB: re-skins through tokens only and falls back to Classic's content and tabs.
// Owned by the Samsara agent: replace this file (keep the export name and the contract in index.js).
import { renderTabs } from "../nav.js";

export const samsaraParadigm = {
  id: "samsara",
  label: "Samsara",
  blurb: "A wheel: the answer at the hub, each view a spoke, time as the rim.",
  tokens: {
    light: { "--bg": "#f7f3ec", "--surface": "#fffdf9", "--line": "#e2d8c8" },
    dark: { "--bg": "#17131a", "--surface": "#211b24", "--line": "#3a3040" },
  },
  css: "",
  frame: (view, html) => html,
  nav: (views) => renderTabs(views),
  present: () => null,
};
