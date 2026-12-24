// The Code view's dependency matrix (ARCH-11): one row per module (or file) and one column per
// module, each cell the import statements from the row to the column, a pair inside a cycle marked
// both ways. It is its own equal table: an accessible <table> with a caption and scoped headers.
// Pure; every string escaped, the input never written to. Names carry a cv prefix (one page scope).
import { esc, fmtNum } from "../format.js";
import { cvName } from "./treemap.js";

/** The matrix's rows: ids in the nodes' order, and per row its cells { weight, cyclic, ghost } and its imports out. */
export function cvMatrixRows(nodes, edges) {
  const ids = nodes.map((n) => n.path);
  const col = new Map(ids.map((id, k) => [id, k]));
  const rows = ids.map((id) => ({ id, cells: ids.map(() => ({ weight: 0, cyclic: false, ghost: false })), out: 0 }));
  const known = edges.filter((e) => col.has(e.from) && col.has(e.to));
  // A pair imported by an edge there at the playhead (every edge in Now; in History a ghosted one isn't).
  const live = new Set(known.filter((e) => !e.ghost).map((e) => `${col.get(e.from)},${col.get(e.to)}`));
  for (const e of known) {
    const r = rows[col.get(e.from)];
    const c = r.cells[col.get(e.to)];
    c.weight += e.weight;
    c.ghost = !live.has(`${col.get(e.from)},${col.get(e.to)}`);
    r.out += e.weight;
  }
  // A pair importing each other at the playhead (or an edge the analysis marked cyclic) is a cycle, marked both ways.
  for (const e of known) {
    const [a, b] = [col.get(e.from), col.get(e.to)];
    if (e.ghost) continue;
    if (e.cyclic || live.has(`${b},${a}`)) { rows[a].cells[b].cyclic = true; if (live.has(`${b},${a}`)) rows[b].cells[a].cyclic = true; }
  }
  return { ids, rows };
}

/** The matrix as a table: opts { href(path), label, unit (what a weight counts: import statements, or in History file imports) }; a ghosted pair (History, not at the playhead) is outlined and said so. Row and column heads link to each node's level. */
export function cvRenderMatrix(nodes, edges, opts) {
  if (!nodes.length) return `<div class="cv-matrix"><p class="meta">Nothing to draw yet.</p></div>`;
  const nameOf = new Map(nodes.map((n) => [n.path, cvName(n)]));
  const m = cvMatrixRows(nodes, edges);
  const unit = opts.unit ?? "statement";
  const head = m.ids.map((id) => `<th scope="col"><a href="${esc(opts.href(id))}" data-focus="${esc(id)}">${esc(nameOf.get(id))}</a></th>`).join("");
  const body = m.rows.map((r) => `<tr><th scope="row"><a href="${esc(opts.href(r.id))}" data-focus="${esc(r.id)}">${esc(nameOf.get(r.id))}</a></th>${r.cells.map((c, k) => {
    if (!c.weight) return `<td class="num cv-m0"><span class="sr">none</span></td>`;
    const words = `${nameOf.get(r.id)} imports ${nameOf.get(m.ids[k])}: ${fmtNum(c.weight)} ${unit}${c.weight === 1 ? "" : "s"}${c.cyclic ? ", in a cycle" : ""}${c.ghost ? ", not at the playhead" : ""}`;
    return `<td class="num${c.cyclic ? " cv-mcyc" : ""}${c.ghost ? " cv-mghost" : ""}" aria-label="${esc(words)}">${esc(fmtNum(c.weight))}${c.cyclic ? '<span aria-hidden="true"> ↻</span>' : ""}</td>`;
  }).join("")}<td class="num">${esc(fmtNum(r.out))}</td></tr>`).join("");
  return `<div class="cv-matrix ltbl"><table><caption>${esc(opts.label ?? "Dependency matrix")}: each row's import statements into each column; ↻ marks a pair in a cycle</caption><thead><tr><th scope="col">Imports ↓ from → into</th>${head}<th scope="col" class="num">Total</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
