/**
 * The schema replay's notes (ARCH-35, ARCH-38): what it couldn't read in a namespace (`partly`) and where a namespace's
 * models and its migrations disagree. They are kept as entity rows beside the tables and columns: History's
 * `entity_spans` (so a note's span opens and closes with the commits that change it) and Now's `code_entities`. They
 * are read back from either and worded once, for History's Data section and the db: panel in Now and History alike.
 * Their rows are `note-rows.ts`'s (kept apart so the Code view's answer can read notes without History's fid hashing).
 */
import type { Disagreement, PartlyNote } from "./replay.ts";
import { ordinal } from "./source-types.ts";

export type SchemaNotes = { partly: PartlyNote[]; disagreements: Disagreement[] };

const byNamespace = (a: { namespace: string }, b: { namespace: string }) => ordinal(a.namespace, b.namespace);

/** The notes among entity rows (attrs read), each kind by namespace; other kinds left out. */
export function schemaNotesOf(rows: readonly { kind: string; attrs: unknown }[]): SchemaNotes {
  const of = <T>(kind: string) => rows.filter((r) => r.kind === kind).map((r) => r.attrs as T);
  return { partly: of<PartlyNote>("partly").sort(byNamespace), disagreements: of<Disagreement>("disagreement").sort(byNamespace) };
}

const SHOWN = 3;
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0]!);

/** Each note in a sentence: a partly read namespace naming its first few unread items, then each disagreement. */
export function schemaNoteWords(n: SchemaNotes): string[] {
  const partly = n.partly.map((p) => {
    const shown = p.items.slice(0, SHOWN).map((i) => `${i.what} in ${i.path}${i.line ? ` (line ${i.line})` : ""}`);
    const named = p.items.length > SHOWN ? `${shown.join(", ")} and ${p.items.length - SHOWN} more` : list(shown);
    return `${p.namespace} is partly read: ${named} aren't followed, so its tables may differ.`;
  });
  const disagree = n.disagreements.map((d) => {
    const sides = [d.onlyInModels.length ? `only the models have ${list(d.onlyInModels)}` : "", d.onlyInMigrations.length ? `only the migrations have ${list(d.onlyInMigrations)}` : ""].filter(Boolean);
    return `${d.namespace}'s ${d.models} models and its migrations disagree: ${sides.join("; ")}.`;
  });
  return [...partly, ...disagree];
}
