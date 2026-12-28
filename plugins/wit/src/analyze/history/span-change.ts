/**
 * Spans over a range (ARCH-29, ARCH-36, ARCH-39): whether a span holds at a position, and a thing's change in (A, C] from
 * its spans, as the Map, its entities and the entity graphs read it. Pure.
 */

/** Whether a span [f, t) holds at `pos` (an open span, t null, holds from f on). */
export const covers = (s: { f: number; t: number | null }, pos: number) => s.f <= pos && (s.t === null || s.t > pos);

/**
 * A thing's change in (A, C] from its spans over the range, each with what it holds (`attrs`): there at C and not at A,
 * added; at both with other attrs, modified; not there at C, removed when a span ended in (A, C], else later; null: none.
 */
export function changeAt(list: { f: number; t: number | null; attrs: string }[], A: number, C: number): "added" | "modified" | "removed" | "later" | null {
  const [a, c] = [list.find((x) => covers(x, A)), list.find((x) => covers(x, C))];
  return c ? (!a ? "added" : a.attrs !== c.attrs ? "modified" : null) : list.some((x) => x.t !== null && x.t > A && x.t <= C) ? "removed" : "later";
}

