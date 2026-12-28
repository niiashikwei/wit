/**
 * The schema replay's notes as entity rows (ARCH-35, ARCH-38; read back and worded in notes.ts). A note's eid is its
 * namespace's (and, for a disagreement, the models' framework's), so its row changes in place as its items do and its
 * span runs while the note holds.
 */
import { hashFid } from "../history/findings.js";
                                              
                                                            

                                                                                                                                            

/** Each note as its row: the partly read namespaces, then the disagreements. */
export function schemaNoteRows(n             )                  {
  return [
    ...n.partly.map((attrs)                => ({ kind: "partly", eid: hashFid("partly", attrs.namespace), attrs })),
    ...n.disagreements.map((attrs)                => ({ kind: "disagreement", eid: hashFid("disagreement", attrs.namespace, attrs.models), attrs })),
  ];
}
