/**
 * .NET endpoints (CODE-19): ASP.NET Core attribute-routed controllers and minimal APIs in C#, keyed
 * `<METHOD> <resolved path>`, each with its handler (`Class.Method` for an action; the method group
 * passed, or the enclosing method, for a minimal API). Pure, linear and never throwing; it reads the
 * code scanner's tokens (so comments and strings are never code) and keeps only methods, route templates
 * and handler names.
 *
 * - `endpoints-dotnet-strings.ts`: C# string literals, same-file `const string` fields and the canonical
 *   route form (one leading `/`, no empty segment, each parameter written `{name}`).
 * - `endpoints-dotnet-structure.ts`: the structure pass: types, attributes and members, every method a
 *   type declares and every method declared with a body.
 * - `endpoints-dotnet-controllers.ts`: attribute-routed controller actions, from the methods types declare.
 * - `endpoints-dotnet-minimal.ts`: `Map…` route calls under the `MapGroup` prefixes their receivers carry.
 *
 * The text every constant, join and key builds is capped at a multiple of the input, and every pass
 * visits each token a bounded number of times.
 */
import { languageOf, SPECS } from "../code/languages.js";
import { lex,           } from "../code/tokenize.js";
import { readControllers } from "./endpoints-dotnet-controllers.js";
import { readMinimal } from "./endpoints-dotnet-minimal.js";
import { collectConstants,          } from "./endpoints-dotnet-strings.js";
import {                            readStructure } from "./endpoints-dotnet-structure.js";

                         

/** The ASP.NET Core endpoints declared in a C# file, in the order written. */
export function dotnetEndpoints(file        , text        , work       = { n: 0 })             {
  if (languageOf(file) !== "csharp") return [];
  const src = typeof text === "string" ? text : "";
  const toks = lex(src, SPECS.csharp .lex, work).toks;
  const C      = { toks, text: src, work, budget: 4 * src.length + 4096, consts: new Map(), values: new Map(), busy: new Set(), depth: 0 };
  collectConstants(C);
  const structure = readStructure(C);
  const controllers = readControllers(C, structure.declared);
  const minimal = readMinimal(C, structure.methods, structure.decls);
  return merge(controllers, minimal);
}

/** Two lists of endpoints, each in token order, merged into one in token order. */
function merge(a         , b         )             {
  const out             = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (j >= b.length || (i < a.length && a[i] .at <= b[j] .at)) out.push(a[i++] .e);
    else out.push(b[j++] .e);
  }
  return out;
}
