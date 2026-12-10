// The seeded model every paradigm is checked against: frozen tool answers for every view
// (test/fixtures/paradigm-data.json) and the page states each view is rendered in.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFINITIONS } from "../../src/core/definitions.ts";
import { KEY_NUMBERS, VIEWS } from "../../web/src/nav.js";

export const FIXTURES = join(import.meta.dirname, "..", "fixtures");
const seeded = JSON.parse(readFileSync(join(FIXTURES, "paradigm-data.json"), "utf8"));
/** The frozen tool answers, keyed by tool name. */
export const DATA: Record<string, any> = seeded.data;
/** The clock the fixture was made at. */
export const NOW: number = seeded.now;
export const DEFS = DEFINITIONS as any[];

/** Each page state a view is pinned in: the default, each "Why?" open, details shown, a product lens, still loading. */
export function states(view: string): { key: string; s: Record<string, any>; data: Record<string, any> }[] {
  const base: Record<string, any> = { canApply: true, discover: { dismissed: [], scanning: false, now: NOW }, coachLine: view === "overview" ? "You named files in 9 of 10 prompts." : null };
  const out = [{ key: view, s: base, data: DATA }];
  for (const k of (KEY_NUMBERS as any)[view] ?? []) out.push({ key: `${view}?metric=${k.id}`, s: { ...base, metric: k.id }, data: DATA });
  out.push({ key: `${view}?details=1`, s: { ...base, details: true }, data: DATA });
  out.push({ key: `${view}?product=codex`, s: { ...base, product: "codex" }, data: DATA });
  out.push({ key: `${view}?readonly`, s: { ...base, canApply: false }, data: DATA });
  out.push({ key: `${view}#loading`, s: base, data: {} });
  return out;
}

/** Every view but the Glossary (whose content is the glossary itself, not a summary). */
export const SUMMARY_VIEWS: string[] = VIEWS.map((v: any) => v.key).filter((k: string) => k !== "glossary");
