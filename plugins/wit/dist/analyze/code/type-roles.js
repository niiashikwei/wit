/**
 * A file's DDD roles, one rule for Now's type rows (now-entities.ts) and History's role layers (history/graph-read.ts),
 * so Layers by role in History equals Now's at HEAD. Given what the detectors found at the file's real path:
 *
 * - each type's role from base types and decorators (`roles`, CODE-29, with its confidence) comes first;
 * - else the first role conventions give it, "likely" (`roles-likely`, CODE-30);
 * - and over both, the role `wit.json "roles"` sets ("set"), by `<path>#<name>` and then by name (own keys only, so a
 *   type named `constructor` is set by nothing), for every type the file declares: the names given and those the
 *   detectors name.
 *
 * Only a class language's file that isn't test code has types to give roles to (`typedFile`). Pure.
 */
import { isTestFile } from "../../core/code.js";
import { languageOf } from "./languages.js";

/** A type's role and how it is known: a detector's confidence, "likely" (conventions) or "set" (wit.json). */
                                                            
/** A role a detector found for a type of the file. */
                                                                             

const CLASS_LANGUAGES = new Set(["typescript", "javascript", "python", "java", "kotlin", "csharp"]);

/** Whether a file's types are given roles: a class language's file that isn't test code. */
export function typedFile(path        )          {
  const lang = languageOf(path);
  return lang !== null && CLASS_LANGUAGES.has(lang) && !isTestFile(path);
}

/** Each type's role in the file at `path`, by name (see the header); a type with none is left out. */
export function typeRolesOf(path        , names                  , found                                                               , set                                  )                        {
  const out = new Map                  ();
  for (const r of found.roles) out.set(r.symbol, { role: r.role, confidence: r.confidence });
  for (const r of found.likely) if (!out.has(r.symbol)) out.set(r.symbol, { role: r.role, confidence: r.confidence });
  const own = (key        ) => (Object.hasOwn(set, key) ? set[key] : undefined);
  for (const name of new Set([...names, ...found.roles.map((r) => r.symbol), ...found.likely.map((r) => r.symbol)])) {
    const role = own(`${path}#${name}`) ?? own(name);
    if (role !== undefined) out.set(name, { role, confidence: "set" });
  }
  return out;
}
