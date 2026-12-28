/**
 * The schema replay's notes as entity rows (ARCH-35, ARCH-38; read back and worded in notes.ts). A note's eid is its
 * namespace's (and, for a disagreement, the models' framework's), so its row changes in place as its items do and its
 * span runs while the note holds.
 */
import { hashFid } from "../history/findings.ts";
import type { SchemaNotes } from "./notes.ts";
import type { Disagreement, PartlyNote } from "./replay.ts";

export type SchemaNoteRow = { kind: "partly"; eid: string; attrs: PartlyNote } | { kind: "disagreement"; eid: string; attrs: Disagreement };

/** Each note as its row: the partly read namespaces, then the disagreements. */
export function schemaNoteRows(n: SchemaNotes): SchemaNoteRow[] {
  return [
    ...n.partly.map((attrs): SchemaNoteRow => ({ kind: "partly", eid: hashFid("partly", attrs.namespace), attrs })),
    ...n.disagreements.map((attrs): SchemaNoteRow => ({ kind: "disagreement", eid: hashFid("disagreement", attrs.namespace, attrs.models), attrs })),
  ];
}
