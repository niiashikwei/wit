// Generates the Wit 2.16 "Seven tabs" mockup boards (.dc.html) into the folder given, from shared helpers
// (lib.mjs) and one data set (data.mjs), so the same item has the same value on every board. Each board is
// recorded in boards.json (file, title, width, canvas row) for shoot.mjs and canvas.mjs.
import { writeFileSync } from "node:fs";
import { BOARDS, OUT } from "./lib.mjs";
import { overviewBoards } from "./overview.mjs";
import { practicesBoards } from "./practices.mjs";
import { improvementsBoards } from "./improvements.mjs";
import { codeBoards } from "./code.mjs";
import { designBoards } from "./designs.mjs";
import { toggleBoards } from "./toggle.mjs";

overviewBoards();
practicesBoards();
toggleBoards();
improvementsBoards();
codeBoards();
designBoards();
const ROWS = {
  overview: "Overview becomes a ranked briefing: Classic dark and light, Hybrid, and a phone",
  designs: "Overview in the other four designs, on the busy seed: Samsara, Matrix, Bleach and Stormlight",
  states: "Honest states, and what Wit has cost since the project began (Classic light and Hybrid)",
  practices: "Practices takes in Setup: Practices and Tools, Classic dark and Hybrid, and Tools at 360 px",
  practices2: "Practices › Products and Machine, Classic dark and Hybrid",
  toggle: "Practices › By practice: switching a practice on or off opens the toggle panel (overlaps, trade-off, Confirm or Cancel), Classic dark and Hybrid, and a bottom sheet at 360 px",
  improvements: "Improvements takes in Discover: Next and Trials, Classic dark and Hybrid, and Next at 360 px",
  improvements2: "Improvements › Guardrails and Catalogue (Discover's scan), Classic dark and Hybrid",
  code: "Code gains Delivery (was Flow) and History's delivery markers, Classic dark and Hybrid, and Delivery at 360 px",
};
writeFileSync(`${OUT}/../boards.json`, JSON.stringify({ rows: ROWS, boards: BOARDS }, null, 1));
console.log(`ok: ${BOARDS.length} boards`);
