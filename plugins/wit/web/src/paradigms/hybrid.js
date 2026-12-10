// Hybrid: research-backed data-interface patterns (answer first, ⌘K first, semantic zoom, small
// multiples, a timeline scrubber). STUB: re-skins through tokens only and falls back to Classic.
// Owned by the Hybrid agent: replace this file (keep the export name and the contract in index.js).
import { renderTabs } from "../nav.js";

export const hybridParadigm = {
  id: "hybrid",
  label: "Hybrid",
  blurb: "The best of both, from research: answer first, semantic zoom, small multiples.",
  tokens: {
    light: { "--bg": "#f6f6f8", "--surface": "#ffffff", "--line": "#dcdce3" },
    dark: { "--bg": "#111114", "--surface": "#1a1a1f", "--line": "#2c2c33" },
  },
  css: "",
  frame: (view, html) => html,
  nav: (views) => renderTabs(views),
  present: () => null,
};
