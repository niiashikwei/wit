/** How Wit writes a count beside its noun, on the server's side (the page's own are in web/src/format.js). */

/** The noun for a count: "run" for one, else its plural. */
export const noun = (n        , one        , many = `${one}s`) => (n === 1 ? one : many);
/** A count with its noun: "1 run", "3 runs". */
export const count = (n        , one        , many         ) => `${n} ${noun(n, one, many)}`;
