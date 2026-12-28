// History's summary on the page (ARCH-27, SNAP-6): what wit_evolution_page answers, rendered as it comes. The server
// ranks (rankFindings), writes the headline and labels the range (src/analyze/history/summary.ts); this only draws
// them, in the order given, never ranking again. In the stage's panel: the headline with its one action, "▶ Play the
// story"; the six sections with their counts, each a disclosure drilled section → item → commits → Show me, whose link
// sets the focus, the Map's filter and the selection; API and Data as entities, then their files, and Data's last
// schema change (ARCH-38); Infra's CI jobs, Docker stages, compose services and Terraform resources (2.15, ARCH-41); every section "reading… k%" until the range is read; and Copy as Markdown. As table, the same tree with every level
// open. No author is named here or by the server (PRIV-8): a commit is its short SHA, masked subject and AI mark.
// Pure, but for hsCopy, which reads and writes through what it is given. Names carry an hs prefix: the page bundle
// shares one scope.
import { esc } from "../format.js";
import { MAP_ONLY } from "../code/pics.js";

const hsShort = (sha) => sha.slice(0, 7);
const hsDir = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
/** What holds a subject on the Map: a function's file (its part after the first # past the last /), else its folder. */
const hsParent = (p) => {
  const i = p.indexOf("#", p.lastIndexOf("/") + 1);
  return i >= 0 ? p.slice(0, i) : hsDir(p);
};

/**
 * What Show me sets for a flag's subjects (files, modules or functions) and family: the focus, what holds every
 * subject (a folder, or a function's file; none at the root); the Map's filter, the family when the Map draws it;
 * the selection, the first.
 */
export function hsShowOf(subjects, family) {
  const dirs = subjects.map((s) => hsParent(s).split("/"));
  const common = dirs.length ? dirs.reduce((a, d) => {
    let i = 0;
    while (i < a.length && a[i] === d[i]) i++;
    return a.slice(0, i);
  }) : [];
  return { focus: common.join("/") || null, only: MAP_ONLY.includes(family) ? family : null, sel: subjects[0] ?? null };
}

/** The drill's open keys with `key` toggled. */
export const hsToggle = (open, key) => ((open ?? []).includes(key) ? open.filter((k) => k !== key) : [...(open ?? []), key]);

/** An AI mark with its basis: "no AI mark", or "AI (<product>)" and how it is known. */
export function hsMark(a) {
  if (a.basis === "trailer" || a.basis === "via merge") return `${a.label} (${a.basis})`;
  if (a.basis === "linked session") return `${a.label} (linked session, ${Math.round(a.confidence * 100)}%)`;
  return a.label;
}
const hsSubject = (s) => (s ? ` “${esc(s)}”` : "");
/** The word for the commit a flag names. */
const hsRole = (cls) => (cls === "fixed" || cls === "reintroduced" ? cls : "introduced");
const hsPending = (f) => f.blame === "pending" || !f.commit;

/** The commits a flag names: where it was introduced (or reintroduced, or fixed), how surely, and its latest rise. */
function hsCommits(f) {
  const role = hsRole(f.class);
  if (hsPending(f)) return [`${role}: blame pending, History is still reading earlier commits`];
  const c = f.commit;
  const via = c.via ? ` (via merge of <code>${hsShort(c.via)}</code>)` : "";
  const lines = [`${role} ${f.blame === "bounded" ? "at or before" : "in"} <code>${hsShort(c.sha)}</code>${via}${hsSubject(c.subject)} · ${esc(hsMark(c.attribution))}`];
  if (f.worseSince) lines.push(`worse since <code>${hsShort(f.worseSince)}</code>`);
  return lines;
}

/** A section's title and its change, with its events counted apart; below complete, how much of the range is read (`read`, 0 from an answer before 2.14). */
function hsChange(sec, complete, read) {
  if (!complete) return `reading… ${read ?? 0}%`;
  return `${sec.change}${sec.events ? ` · ${sec.events} ${sec.events === 1 ? "event" : "events"}` : ""}`;
}
/** Data's last schema change, once read: its words (the table's) and its short SHA. */
const hsLast = (sec, complete) => (complete && sec.last ? { words: "schema last changed in", sha: hsShort(sec.last.sha) } : null);
/** What a section with nothing in it says. */
const hsNone = (sec) => {
  if (sec.id === "api") return "No endpoint or file of this kind changed in this range.";
  if (sec.id === "data") return "No table, column or file of this kind changed in this range.";
  if (sec.id === "infra") return "No CI job, Docker stage, compose service, Terraform resource or file of this kind changed in this range.";
  return "No flags in this range.";
};

/** A disclosure button and the region it opens. */
const hsDrill = (id, key, open, label) => `<button type="button" class="hs-d" id="hs-d-${id}" data-hs="${esc(key)}" aria-expanded="${open}" aria-controls="hs-${id}">${label}</button>`;

/** One flag: its rank, class, story and muted state; opened, the commits it names and Show me. */
function hsItem(f, o) {
  const id = `i-${f.fid}`;
  const open = o.open.includes(`i:${f.fid}`);
  const muted = f.muted ? ' <span class="hs-muted">muted</span>' : "";
  const label = `<span class="hs-rank">#${f.rank}</span> <span class="hs-cls">${esc(f.class)}</span> <span class="hs-story">${esc(f.story)}</span>${muted}`;
  const s = hsShowOf(f.subjects, f.family);
  const more = open ? `<ul class="hs-commits plain">${hsCommits(f).map((l) => `<li class="hs-commit">${l}</li>`).join("")}</ul><a class="hs-show" href="${esc(o.href(s.focus, { only: s.only, sel: s.sel }))}">Show me</a>` : "";
  return `<li class="hs-item">${hsDrill(id, `i:${f.fid}`, open, label)}<div id="hs-${id}" class="hs-more"${open ? "" : " hidden"}>${more}</div></li>`;
}

/** An entity's Show me: its key, focused and selected, with no filter. */
const hsEntityShow = (e, o) => o.href(e.key, { only: null, sel: e.key });
const hsEntityCommit = (e) => `${esc(e.class)} in <code>${hsShort(e.commit.sha)}</code>${hsSubject(e.commit.subject)} · ${esc(hsMark(e.commit.attribution))}`;

/** One entity changed (API and Data, 2.14; Infra, 2.15): its class and story; opened, the commit that made it so and Show me. */
function hsEntity(sec, e, i, o) {
  const id = `e-${sec.id}-${i}`;
  const open = o.open.includes(`e:${sec.id}:${i}`);
  const label = `<span class="hs-cls">${esc(e.class)}</span> <span class="hs-story">${esc(e.story)}</span>`;
  const more = open ? `<ul class="hs-commits plain"><li class="hs-commit">${hsEntityCommit(e)}</li></ul><a class="hs-show" href="${esc(hsEntityShow(e, o))}">Show me</a>` : "";
  return `<li class="hs-item hs-entity" data-key="${esc(e.key)}">${hsDrill(id, `e:${sec.id}:${i}`, open, label)}<div id="hs-${id}" class="hs-more"${open ? "" : " hidden"}>${more}</div></li>`;
}

/** A changed file's Show me: its folder, with the file selected and no filter (the panel's and the table's one link). */
const hsFileShow = (x, o) => o.href(hsDir(x.path) || null, { only: null, sel: x.path });

/** One changed file (API's, Data's and Infra's, after their entities): its change and path; opened, its commit and Show me (its own cell). */
function hsFile(sec, x, i, o) {
  const id = `f-${sec.id}-${i}`;
  const open = o.open.includes(`f:${sec.id}:${i}`);
  const label = `<span class="hs-cls">${esc(x.change)}</span> <span class="hs-story">${esc(x.path)}</span>`;
  const more = open ? `<ul class="hs-commits plain"><li class="hs-commit">${esc(x.change)} in <code>${hsShort(x.sha)}</code>${hsSubject(x.subject)} · ${esc(hsMark(x.attribution))}</li></ul><a class="hs-show" href="${esc(hsFileShow(x, o))}">Show me</a>` : "";
  return `<li class="hs-item hs-file">${hsDrill(id, `f:${sec.id}:${i}`, open, label)}<div id="hs-${id}" class="hs-more"${open ? "" : " hidden"}>${more}</div></li>`;
}

/** One section: its title and change, a disclosure; opened, its flags (or entities, then files) in the server's order, Tests' coverage and Data's schema notes. */
function hsSection(sec, complete, read, o) {
  const last = hsLast(sec, complete);
  const lastHtml = last ? ` · <span class="hs-last">${last.words} <code>${last.sha}</code></span>` : "";
  const head = `<span class="hs-t">${esc(sec.title)}</span> <span class="hs-c">${esc(hsChange(sec, complete, read))}${lastHtml}</span>`;
  if (!complete) return `<li class="hs-sec" data-section="${esc(sec.id)}">${head}</li>`;
  const open = o.open.includes(`s:${sec.id}`);
  let items = "";
  if (open) {
    const files = () => sec.files.map((x, i) => hsFile(sec, x, i, o));
    const rows = sec.entities ? [...sec.entities.map((e, i) => hsEntity(sec, e, i, o)), ...files()] : sec.items.map((f) => hsItem(f, o));
    items = rows.join("") || `<li class="meta">${hsNone(sec)}</li>`;
    if (sec.coverage) {
      const { lines: l, changedCode: cc } = sec.coverage;
      const pct = (v) => (v === null ? "" : ` (${v}%)`);
      items += `<li class="hs-cov meta">Coverage: lines ${esc(l.a.label)}${pct(l.a.value)} → ${esc(l.b.label)}${pct(l.b.value)}; changed code ${esc(cc.label)}${pct(cc.value)}</li>`;
    }
    // Data: what the schema replay couldn't read at B and where models and migrations disagree (ARCH-35).
    items += (sec.notes ?? []).map((n) => `<li class="hs-note meta">${esc(n)}</li>`).join("");
  }
  return `<li class="hs-sec" data-section="${esc(sec.id)}">${hsDrill(sec.id, `s:${sec.id}`, open, head)}<ul id="hs-${esc(sec.id)}" class="hs-items plain"${open ? "" : " hidden"}>${items}</ul></li>`;
}

/**
 * The panel's summary for a page answer: o { open (the drill's keys), play (the range's first commit, Play's
 * playhead, or null), playFor (how long the story plays, "~40 s"), href(focus, { only, sel }) (a link keeping the
 * page's scope and range) }. Nothing without one.
 */
export function hsPanel(page, o) {
  const s = page?.summary;
  if (!s) return "";
  const complete = page.readiness === "complete";
  const play = o.play ? `<button type="button" id="hs-play" class="btn" data-at="${esc(o.play)}">▶ Play the story${o.playFor ? ` (${esc(o.playFor)})` : ""}</button>` : "";
  const lead = page.headline ? `<div class="hs-lead"><p class="hs-head">${esc(page.headline)}</p>${play}</div>` : "";
  const copy = complete ? `<p class="hs-tools"><button type="button" id="hs-copy" class="btn">Copy as Markdown</button></p>` : "";
  return `<div class="hs">${lead}<ul class="hs-secs plain">${s.sections.map((x) => hsSection(x, complete, page.read, o)).join("")}</ul>${copy}</div>`;
}

/** As table: the same tree, every level open: a row per section, then one per flag, entity or file, in the server's order. o { href }. */
export function hsTable(page, o) {
  const s = page?.summary;
  if (!s) return "";
  const complete = page.readiness === "complete";
  const td = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  const show = (href) => `<a class="hs-show" href="${esc(href)}">Show me</a>`;
  const groups = s.sections.map((sec) => {
    const last = hsLast(sec, complete);
    const head = `<tr><th scope="rowgroup" colspan="6">${esc(sec.title)}: ${esc(hsChange(sec, complete, page.read))}${last ? ` · ${last.words} ${last.sha}` : ""}</th></tr>`;
    const files = () => sec.files.map((x) => td(["–", esc(x.change), esc(x.path), `${hsShort(x.sha)}${hsSubject(x.subject)}`, esc(hsMark(x.attribution)), show(hsFileShow(x, o))]));
    const entities = () => sec.entities.map((e) => td(["–", esc(e.class), esc(e.story), `${hsShort(e.commit.sha)}${hsSubject(e.commit.subject)}`, esc(hsMark(e.commit.attribution)), show(hsEntityShow(e, o))]));
    const rows = !complete
      ? []
      : sec.entities
        ? [...entities(), ...files()]
        : sec.items.map((f) => {
          const sh = hsShowOf(f.subjects, f.family);
          const commit = hsPending(f) ? "blame pending" : `${hsShort(f.commit.sha)}${hsSubject(f.commit.subject)}`;
          return td([`#${f.rank}`, `${esc(f.class)}${f.muted ? " (muted)" : ""}`, esc(f.story), commit, hsPending(f) ? "–" : esc(hsMark(f.commit.attribution)), show(o.href(sh.focus, { only: sh.only, sel: sh.sel }))]);
        });
    return `<tbody>${head}${rows.join("")}</tbody>`;
  });
  const cols = ["Rank", "Class", "Flag or file", "Commit", "AI mark", "Show me"].map((c) => `<th scope="col">${c}</th>`).join("");
  return `<div class="ltbl hx-tblw"><table class="hs-tbl" id="hs-table"><caption>History, ${esc(page.range.label)}, as a table</caption><thead><tr>${cols}</tr></thead>${groups.join("")}</table></div>`;
}

/**
 * Copy as Markdown (SNAP-6): the page's Markdown for the range's own commits (the answer's ends, so it is the range
 * shown), written with `io.clip`; `io.fetch(args)` reads wit_evolution_page. Says what happened, in words.
 */
export async function hsCopy(io, range) {
  try {
    const a = await io.fetch({ detail: "markdown", from: range.from.sha, to: range.to.sha });
    if (!a?.markdown) return "Nothing to copy yet: History is still reading this range.";
    await io.clip(a.markdown);
    return "Copied as Markdown.";
  } catch (e) {
    return `Couldn't copy: ${e.message}`;
  }
}
