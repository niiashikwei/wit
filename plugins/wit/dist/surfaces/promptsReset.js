/**
 * Starting the Coach fresh (COACH-7), as the dashboard and the CLI ask for it: the store's reset, and, when it
 * deletes prompt text, the files of a damaged store Wit set aside (DATA-19), which may still hold some. Wit never
 * deletes one of those by itself, so the answer names each (home as ~) and says what deleting it does.
 */
import { resetPrompts } from "../analyze/coach.js";
import { noun } from "../core/count.js";
import { tildeHome } from "../core/privacy.js";
import { setAsideFiles } from "../core/store.js";
                                            

const asideNote = (files          ) => {
  const n = files.length;
  return `Still on disk: ${files.join(", ")}. Wit set ${noun(n, "this file", "these files")} aside when the store was damaged, and ${noun(n, "it", "they")} may still hold prompts; deleting ${noun(n, "it", "them")} clears them.`;
};

/** Resets the project's prompts; `setAside` and `note` are there only when prompt text was to go and a file set aside may keep some. */
export function startFresh(p         , now        , forget         )                                                                           {
  const r = resetPrompts(p.db, now, { forget });
  const setAside = forget && p.dbFile ? setAsideFiles(p.dbFile).map((f) => tildeHome(f)) : [];
  return setAside.length ? { ...r, setAside, note: asideNote(setAside) } : r;
}
