// The Code view's treemap (ARCH-11): modules as rectangles, area by code lines (nloc), colour by a
// chosen measure (complexity, churn, coverage or size) in five steps. Pure: nodes in, an SVG string
// and its equal table out; every string escaped, the input never written to. The layout is the
// dashboard's own squarify (charts.js). Names carry a cv prefix: the page bundle shares one scope.
import { squarify } from "../charts.js";
import { esc, fmtCount, fmtNum, fmtPct } from "../format.js";

/** The colour measures, with the words a cell and the legend use. */
export const CV_MEASURES = { complexity: "max complexity", churn: "churn", coverage: "coverage", size: "size" };
const CV_COMPLEXITY_STEPS = [5, 10, 20, 40];

/**
 * Rectangles for [{ id, value }] filling box { w, h }: squarified, area proportional to value.
 * Values that are not positive numbers get no cell; ties are laid out in id order, so the same
 * nodes always give the same picture.
 */
export function cvTreemapLayout(items, box) {
  const list = items.filter((i) => Number.isFinite(i.value) && i.value > 0).map((i) => ({ id: i.id, value: i.value }));
  list.sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1));
  return squarify(list, 0, 0, box.w, box.h).map((c) => ({ id: c.item.id, x: c.x, y: c.y, w: c.w, h: c.h }));
}

/** A module's colour step for a measure, 0 (calm) to 4 (needs a look), or null when it was not measured. */
export function cvHeat(measure, n, all) {
  if (measure === "churn" || measure === "size") {
    const key = measure === "churn" ? "churn" : "nloc";
    const max = Math.max(0, ...all.map((x) => x[key]));
    return max ? Math.min(4, Math.floor((n[key] / max) * 5)) : 0;
  }
  if (measure === "coverage") {
    const c = n.coverage;
    return c == null ? null : c >= 0.9 ? 0 : c >= 0.8 ? 1 : c >= 0.6 ? 2 : c >= 0.4 ? 3 : 4;
  }
  return n.maxCyclomatic == null ? null : CV_COMPLEXITY_STEPS.filter((t) => n.maxCyclomatic > t).length;
}

/** A module's figure for a measure, in words. */
function cvMeasureText(measure, n) {
  if (measure === "churn") return `churn ${fmtCount(n.churn, "line")}`;
  if (measure === "coverage") return n.coverage == null ? "coverage not measured" : `coverage ${fmtPct(n.coverage)}`;
  if (measure === "size") return fmtCount(n.files, "file");
  return n.maxCyclomatic == null ? "max complexity not measured" : `max complexity ${fmtNum(n.maxCyclomatic)}`;
}

/** A node's name for people: its name, else its path, else "(root)". */
export const cvName = (n) => n.name || n.path || "(root)";

/**
 * A box's label cut to fit `chars` (the treemap's and the dependency map's), keeping its end (a path's end says most):
 * the whole name when it fits, else its end from the start of a word (after a `/`, `.`, `_`, `-` or space), so what a
 * box shows is words of its accessible name (axe's label-content-name-mismatch, ARCH-39); a name with no break in its
 * end keeps the end as it is.
 */
export function cvFit(s, chars) {
  if (s.length <= chars) return s;
  const tail = s.slice(-(chars - 1));
  const cut = /[/._\- ]/.test(s[s.length - tail.length - 1]) ? 0 : tail.search(/[/._\- ]/) + 1;
  return `…${tail.slice(cut)}`;
}

/** The modules as a table: the same figures as the picture, each module a link to its level. */
export function cvModuleTable(nodes, href, caption) {
  const rows = nodes
    .map((n) => `<tr><th scope="row"><a href="${esc(href(n.path))}" data-focus="${esc(n.path)}">${esc(cvName(n))}</a></th><td class="num">${esc(fmtNum(n.nloc))}</td><td class="num">${esc(fmtNum(n.files))}</td><td class="num">${esc(fmtNum(n.maxCyclomatic))}</td><td class="num">${esc(fmtNum(n.churn))}</td><td class="num">${esc(fmtPct(n.coverage))}</td><td class="num">${esc(fmtNum(n.hotspots))}</td></tr>`)
    .join("");
  return `<div class="ltbl cv-tbl"><table><caption>${esc(caption)}</caption><thead><tr><th scope="col">Module</th><th scope="col" class="num">Lines</th><th scope="col" class="num">Files</th><th scope="col" class="num">Max complexity</th><th scope="col" class="num">Churn</th><th scope="col" class="num">Coverage</th><th scope="col" class="num">Hotspots</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/**
 * The treemap of modules (ModuleNode[]): opts { measure, href(path), label, box }. Each cell is a
 * focusable link to the module's level, named in words (its lines and the measure), with its
 * data-focus path; the table under it holds the same figures.
 */
export function cvRenderTreemap(nodes, opts) {
  const measure = CV_MEASURES[opts.measure] ? opts.measure : "complexity";
  const label = opts.label ?? "Treemap of modules";
  const box = opts.box ?? { w: 720, h: 360 };
  if (!nodes.length) return `<figure class="cv-fig cv-tree"><p class="meta">Nothing to draw yet.</p></figure>`;
  const byId = new Map(nodes.map((n) => [n.path, n]));
  const cells = cvTreemapLayout(nodes.map((n) => ({ id: n.path, value: n.nloc })), box)
    .map((c) => {
      const n = byId.get(c.id);
      const heat = cvHeat(measure, n, nodes);
      const name = cvName(n);
      const words = `${name}: ${fmtCount(n.nloc, "line")}, ${cvMeasureText(measure, n)}`;
      const text = c.w > 64 && c.h > 30 ? `<text class="cv-l" x="${(c.x + 7).toFixed(1)}" y="${(c.y + 18).toFixed(1)}" aria-hidden="true">${esc(cvFit(name, Math.floor(c.w / 7.5)))}</text>` : "";
      return `<a class="cv-node" href="${esc(opts.href(n.path))}" data-focus="${esc(n.path)}" tabindex="0" aria-label="${esc(words)}"><rect x="${(c.x + 1).toFixed(1)}" y="${(c.y + 1).toFixed(1)}" width="${Math.max(0, c.w - 2).toFixed(1)}" height="${Math.max(0, c.h - 2).toFixed(1)}" rx="3" fill="var(--cv-heat-${heat ?? "none"})"/>${text}</a>`;
    })
    .join("");
  const legend = `<figcaption class="meta">Area: code lines. Colour: ${esc(CV_MEASURES[measure])}, from calm to needs a look; grey is not measured.</figcaption>`;
  return `<figure class="cv-fig cv-tree"><svg class="cv-svg" viewBox="0 0 ${box.w} ${box.h}" role="group" aria-label="${esc(label)}">${cells}</svg>${legend}${cvModuleTable(nodes, opts.href, `${label}, as a table`)}</figure>`;
}
