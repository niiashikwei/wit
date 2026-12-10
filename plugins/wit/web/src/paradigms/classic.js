// Classic: today's dashboard, unchanged. A pass-through: no tokens, no frame, no mount, Classic's own tabs,
// and present() returns null so every view falls back to Classic's renderSummary byte for byte.
import { renderTabs } from "../nav.js";

export const classicParadigm = {
  id: "classic",
  label: "Classic",
  blurb: "Today's dashboard: headline, key numbers, Why? and details.",
  tokens: { light: {}, dark: {} },
  css: "",
  nav: (views) => renderTabs(views),
  present: () => null,
};
