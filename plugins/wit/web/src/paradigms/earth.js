// Google Earth: projects as places on a stylised globe, altitude as the level of detail, layers,
// a time slider and placemarks. STUB: re-skins through tokens only and falls back to Classic.
// Owned by the Google Earth agent: replace this file (keep the export name and the contract in index.js).
import { renderTabs } from "../nav.js";

export const earthParadigm = {
  id: "earth",
  label: "Google Earth",
  blurb: "A globe: fly from orbit (the answer) down to street level (the details).",
  tokens: {
    light: { "--bg": "#eef3f7", "--surface": "#ffffff", "--line": "#d2dce5" },
    dark: { "--bg": "#0d1620", "--surface": "#14212e", "--line": "#253748" },
  },
  css: "",
  frame: (view, html) => html,
  nav: (views) => renderTabs(views),
  present: () => null,
};
