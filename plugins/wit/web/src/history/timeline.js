// The timeline strip and History's panel on the Code tab's stage (ARCH-28, UX-26, UX-28). In Now the strip is
// collapsed (24 px) to a link into History (the teaser's range) and its HEAD end; in History it is open (56 px):
// a column per commit (or per bucket) of the files changed by section, the range (A, B] shaded, tags, deploy and
// failed-CI marks, the horizon at B₀, the overview band of the whole horizon with the strip's window, the A/B
// brush (an APG multi-thumb slider: each thumb bounded by the other), the playhead within (A, B], and the
// From/To pickers. The panel beside the map (a bottom sheet under 720 px) holds the teaser in Now, and the
// range's label, readiness and summary (history/summary.js) in History, with the selection. The stage's one
// polite status region (UX-26) is mounted in both. The transport (history/playback.js) sits under the pickers, its
// chapter notice at the top of the panel. Pure: the shell passes the answers (wit_evolution's teaser,
// the loader's frames and page), the drafts its keys hold, the drill it keeps open and what it last said.
// Names carry a tl prefix: the page bundle shares one scope.
import { esc, fmtCount } from "../format.js";
import { HX_KEY_TABLE } from "./gestures.js";
import { PB_IDLE, PB_RANK, pbBar, pbChapters, pbEntityRank, pbHelp, pbMotionStyle, pbNotice, pbRankOf, pbSeconds } from "./playback.js";
import { rpPanel } from "./replay.js";
import { hsPanel } from "./summary.js";
import { hmPanel } from "./timemap.js";
import { nmPanel } from "../code/mutes.js";

/** The histogram's sections, bottom up (the strip's file classes: the server's STRIP_SECTIONS, which a test holds it to). */
export const TL_SECTIONS = ["code", "tests", "api", "data", "infra"];
const TL_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The histogram's height in its own units. */
const TL_H = 40;

/** A day as "D Mon YYYY" (UTC), from seconds. */
export function tlDay(t) {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${TL_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The column a commit position falls in: the first whose end is at or after it, -1 outside the strip. */
const tlColOf = (strip, pos) => (pos < strip.domain.from || pos > strip.domain.to ? -1 : strip.cols.pos.findIndex((p) => p >= pos));

/** Whether the playhead's column is in the range (A, B]: after A and at or before B, both on the strip (-1 is a column not on it). */
export const tlInRange = (at, a, b) => a >= 0 && at > a && at <= b;

/** The column a ref names: a tag at it, or its SHA (a prefix of 7 or more characters, or a full SHA); -1 when none. */
export function tlIndexOf(strip, ref) {
  if (!ref) return -1;
  const tag = strip.tags.find((t) => t.name === ref);
  if (tag) return tlColOf(strip, tag.pos);
  return strip.cols.sha.findIndex((s) => (ref.length >= s.length ? ref.startsWith(s) : ref.length >= 7 && s.startsWith(ref)));
}

/** The ref a column writes into the link: a tag at its end, else its 12-character SHA. */
export const tlRefAt = (strip, i) => strip.tags.find((t) => t.pos === strip.cols.pos[i])?.name ?? strip.cols.sha[i];

/** What a slider says of a column: "<sha7> '<subject>' <day>", or for a bucket "<sha7>, <day> (k commits)", "(1 commit)" for one. */
export function tlValueText(strip, i) {
  const c = strip.cols;
  const sha = c.sha[i].slice(0, 7);
  if (strip.bucket > 1) return `${sha}, ${tlDay(c.t[i])} (${fmtCount(c.pos[i] - (i ? c.pos[i - 1] : strip.domain.from - 1), "commit")})`;
  return `${sha} '${c.subject[i]}' ${tlDay(c.t[i])}`;
}

/** A slider's next value for a key (arrows one, Page Up/Down ten, Home/End the bounds), or null for any other key. */
export function tlKey(key, { now, min, max }) {
  const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[key];
  if (step) return Math.min(max, Math.max(min, now + step));
  return key === "Home" ? min : key === "End" ? max : null;
}

/** The teaser's range as the link writes it (tags where they exist, else 12-character SHAs) and its label; none before it has one. */
export function tlTeaserOf(teaser) {
  const r = teaser?.range;
  if (!r?.from) return null;
  const ref = (end) => end.tag ?? end.sha.slice(0, 12);
  return { from: ref(r.from), to: ref(r.to), label: r.label };
}

/** A slider: its role, name, bounds, value and words, at its column's centre. */
function tlThumb(id, cls, label, strip, { now, min, max }) {
  const left = (((now + 0.5) / strip.cols.pos.length) * 100).toFixed(2);
  return `<span id="${id}" class="${cls}" role="slider" tabindex="0" aria-label="${label}" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${now}" aria-valuetext="${esc(tlValueText(strip, now))}" style="left:${left}%"></span>`;
}

/** The histogram: the range shaded, a column per commit stacked by section, tags, marks and the horizon. */
function tlHist(strip, a, b) {
  const c = strip.cols;
  const n = c.pos.length;
  const top = Math.max(1, ...c.pos.map((_, i) => TL_SECTIONS.reduce((t, s) => t + c[s][i], 0)));
  const cols = c.pos.map((_, i) => {
    let y = TL_H;
    const segs = TL_SECTIONS.filter((s) => c[s][i]).map((s) => {
      const h = +((c[s][i] / top) * (TL_H - 4)).toFixed(2);
      y -= h;
      return `<rect class="tl-s tl-s-${s}" x="${i + 0.15}" y="${+y.toFixed(2)}" width="0.7" height="${h}"/>`;
    });
    return `<rect class="tl-col" x="${i}" y="0" width="1" height="${TL_H}"/>${segs.join("")}`;
  });
  const x = (pos) => tlColOf(strip, pos) + 0.5;
  const tags = strip.tags.filter((t) => tlColOf(strip, t.pos) >= 0).map((t) => `<line class="tl-tag" data-name="${esc(t.name)}" x1="${x(t.pos)}" x2="${x(t.pos)}" y1="0" y2="${TL_H}"/>`);
  const marks = strip.marks.filter((m) => tlColOf(strip, m.pos) >= 0).map((m) => `<rect class="tl-mark tl-mark-${m.kind}" x="${x(m.pos) - 0.2}" y="1" width="0.4" height="4"/>`);
  // B₀ is always inside the domain (it ends at the later of B and B₀).
  const b0 = tlColOf(strip, strip.horizon.b0) + 1;
  const horizon = `<line class="tl-horizon" x1="${b0}" x2="${b0}" y1="0" y2="${TL_H}"/>`;
  return `<svg class="tl-hist" viewBox="0 0 ${n} ${TL_H}" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="tl-range" x="${a + 1}" y="0" width="${b - a}" height="${TL_H}"/>${cols.join("")}${tags.join("")}${marks.join("")}${horizon}</svg>`;
}

/** The overview band: the whole horizon's files changed, and the strip's domain as its window. */
function tlOverview(strip) {
  const o = strip.overview;
  const first = o.pos[0] - o.bucket + 1;
  const span = Math.max(1, o.pos.at(-1) - first + 1);
  const top = Math.max(1, ...o.n);
  const w = +(100 / o.pos.length).toFixed(3);
  const bars = o.n.map((v, i) => `<rect x="${+(i * w).toFixed(3)}" y="${+(6 - (v / top) * 6).toFixed(2)}" width="${w}" height="${+((v / top) * 6).toFixed(2)}"/>`).join("");
  const x0 = ((strip.domain.from - first) / span) * 100;
  const x1 = ((strip.domain.to - first + 1) / span) * 100;
  return `<div class="tl-over" aria-hidden="true"><svg viewBox="0 0 100 6" preserveAspectRatio="none" focusable="false">${bars}<rect class="tl-window" x="${+x0.toFixed(2)}" y="0" width="${+(x1 - x0).toFixed(2)}" height="6"/></svg></div>`;
}

/** The pickers: From and To as refs (tags offered), applied with Enter. */
function tlPickers(strip, a, b) {
  const tags = [...strip.tags].reverse().map((t) => `<option value="${esc(t.name)}"></option>`).join("");
  const input = (id, label, i) => `<label class="tl-in">${label} <input id="${id}" type="text" autocomplete="off" spellcheck="false" value="${esc(tlRefAt(strip, i))}" list="tl-tags"></label>`;
  return `<div class="tl-pick">${input("tl-from", "From", a)}${input("tl-to", "To", b)}<datalist id="tl-tags">${tags}</datalist></div>`;
}

/** The range's ends and playhead as column indexes: the drafts the keys hold, else the answer's ends; the play's own column while it plays, else the draft's or the link's playhead (B when it is outside (A, B]). */
function tlEnds(strip, frames, t) {
  const a = t.draft?.a ?? tlIndexOf(strip, frames.range.from.sha);
  const b = t.draft?.b ?? tlIndexOf(strip, frames.range.to.sha);
  const linked = t.play?.col ?? t.draft?.at ?? tlIndexOf(strip, t.at);
  return { a, b, at: tlInRange(linked, a, b) ? linked : b };
}

/** A chapter candidate for each tag on the strip, each new flag and each new endpoint, table (2.14) or Infra entity (2.15) in the summary, at its column, with the words its notice says. */
function tlCandidates(strip, page) {
  const at = (c) => ({ ...c, words: tlValueText(strip, c.col) });
  const tags = strip.tags.map((x) => ({ col: tlColOf(strip, x.pos), rank: PB_RANK.release, kind: "release", name: x.name, title: x.name }));
  const sections = page?.summary?.sections ?? [];
  const items = sections.flatMap((s) => s.items);
  const flags = items.map((f) => ({ f, rank: pbRankOf(f) })).filter((x) => x.rank).map(({ f, rank }) => ({ col: tlIndexOf(strip, f.commit.sha), rank, kind: "flag", item: f, title: f.story }));
  const entities = sections.flatMap((s) => s.entities ?? []).filter(pbEntityRank).map((e) => ({ col: tlIndexOf(strip, e.commit.sha), rank: pbEntityRank(e), kind: "entity", item: e, title: e.story }));
  return [...tags, ...flags, ...entities].filter((c) => c.col >= 0).map(at);
}

/**
 * The play context of History's strip, for the transport's tick (playback.js): t as tlParts's → { a, b, at (columns),
 * tags (the tags' columns on the strip), chapters }, or null with no strip.
 */
export function tlPlayCtx(t) {
  const frames = t.frames ?? t.last;
  const strip = frames?.strip;
  if (!strip) return null;
  const { a, b, at } = tlEnds(strip, frames, t);
  const base = { a, b, at, tags: strip.tags.map((x) => tlColOf(strip, x.pos)).filter((c) => c >= 0).sort((x, y) => x - y) };
  return { ...base, chapters: pbChapters(tlCandidates(strip, t.page), { a, b, secs: pbSeconds(t.play ?? PB_IDLE, base) }) };
}

/** The open strip: the HEAD end, the histogram with the brush and playhead, the overview, the pickers and the transport (its menu and ? Help when open). */
function tlOpen(strip, pc, t, ctx) {
  const n = strip.cols.pos.length;
  const { a, b, at } = pc;
  const brush = `<div class="tl-brush" role="group" aria-label="Range">${tlThumb("tl-a", "tl-thumb", "From", strip, { now: a, min: 0, max: b - 1 })}${tlThumb("tl-b", "tl-thumb", "To", strip, { now: b, min: a + 1, max: n - 1 })}</div>`;
  const play = tlThumb("tl-at", "tl-play", "Playhead", strip, { now: at, min: a + 1, max: b });
  const help = t.help ? pbHelp(HX_KEY_TABLE.map((r) => r.words)) : "";
  return `<div class="tl-main"><div class="tl-track">${tlHist(strip, a, b)}${brush}${play}</div>${tlNow(ctx)}</div>${tlOverview(strip)}${tlPickers(strip, a, b)}${pbBar(t.play ?? PB_IDLE, pc, { menu: t.menu, help: t.help })}${help}`;
}

/** The strip's HEAD end: back to Now. */
const tlNow = (ctx) => `<a id="tl-now" href="${esc(ctx.nowHref)}" class="tl-end">Now</a>`;

/** History's readiness in words: a reason's notice, Complete, or how far the range is read (the page's `read`, 0 from an answer before 2.14). */
function tlReadiness(frames, page) {
  if (frames?.reason) return frames.range.notice ?? `History can't show this range (${frames.reason.replace(/_/g, " ")}).`;
  const r = page?.readiness ?? frames?.readiness ?? null;
  return r === "complete" ? "Complete" : r ? `Reading the range… ${page?.read ?? 0}%: commits listed, flags and entities still being worked out` : "Reading the range…";
}

/**
 * The extend line (ARCH-25, §Moving HEAD): when B was HEAD as the range was first read (`openHead`) and HEAD has moved
 * since, how many commits came after B (by position, so a bucketed strip counts commits, not buckets), B's short SHA, and the range from A to the new
 * HEAD to offer; null otherwise. The range never moves on its own.
 */
export function tlExtendOf(frames, openHead) {
  const strip = frames?.strip;
  if (!strip || !openHead || frames.range.to.sha !== openHead || frames.head.sha === openHead) return null;
  const last = strip.cols.sha.length - 1;
  return { n: strip.cols.pos[last] - strip.cols.pos[tlIndexOf(strip, openHead)], b: openHead.slice(0, 7), from: frames.range.from.tag ?? frames.range.from.sha.slice(0, 12), to: tlRefAt(strip, last) };
}
/** The extend line in words: "N new commits since B: extend?". */
export const tlExtendWords = (x) => `${x.n} new ${x.n === 1 ? "commit" : "commits"} since ${x.b}: extend?`;
/** The extend line's markup: a link, so it is focusable and its range one entry. */
function tlExtend(x, ctx) {
  return x ? `<p class="tl-extend"><a id="tl-extend" href="${esc(ctx.rangeHref(x.from, x.to))}">${esc(tlExtendWords(x))}</a></p>` : "";
}

/** The panel: in Now the teaser, in History a chapter's notice, the range's label, readiness and summary (Play the story from the range's first commit, with how long it plays) and Replay TDD for the commit at the playhead; the selection in both. */
function tlPanel(t, ctx, frames, pc) {
  const sel = t.sel ? `<p class="tl-sel">Selected: ${esc(t.sel)}</p>` : "";
  const grip = `<button type="button" class="tl-grip" aria-expanded="${t.sheet !== "peek"}" aria-controls="hx-panel-more">History details</button>`;
  let peek;
  let more;
  if (!t.history) {
    const teaser = tlTeaserOf(t.teaser);
    peek = teaser
      ? `<p class="eyebrow">History</p><a class="tl-teaser" href="${esc(ctx.rangeHref(teaser.from, teaser.to))}">${esc(teaser.label)}</a>`
      : `<p class="eyebrow">History</p><p class="meta tl-teaser-wait">${t.teaser?.reason ? "No history to show yet: this project has no commits Wit can read." : "Reading this project's history…"}</p>`;
    // The selected file's Now flags with Mute (ARCH-31), from the Code tab's answer; none, the bare line.
    more = (t.sel && nmPanel(t.now, t.sel, { mute: !!t.canMute })) || sel;
  } else {
    const teaser = tlTeaserOf(t.teaser);
    const same = teaser && frames && t.teaser.range.from.sha === frames.range.from?.sha && t.teaser.range.to.sha === frames.range.to?.sha;
    const label = same ? teaser.label : frames?.range?.label ?? "History";
    const story = pc ? `~${Math.max(1, Math.round(pbSeconds(PB_IDLE, pc)))} s` : null;
    const summary = hsPanel(t.page, { open: t.drill ?? [], play: frames?.frames?.sha?.[0] ?? null, playFor: story, href: ctx.href });
    const notice = t.play?.notice ? pbNotice(t.play.notice, { href: ctx.href }) : "";
    peek = `${notice}<h3 class="tl-label">${esc(label)}</h3>${tlExtend(tlExtendOf(frames, t.openHead), ctx)}`;
    // The selected file at the playhead (ARCH-26): its change and each flag's lifecycle, once the Map at the playhead is read.
    const at = t.sel && t.map?.map ? hmPanel(t.map.map, t.sel, { mute: !!t.canMute }) : sel;
    // Replay TDD (PRAC-31) for the commit at the playhead, only where the page can change things.
    const strip = frames?.strip;
    const replay = t.canReplay && strip ? rpPanel({ sha: strip.cols.sha[pc.at], subject: strip.cols.subject[pc.at], run: t.replay }) : "";
    more = `<p class="tl-ready meta">${esc(tlReadiness(frames, t.page))}</p>${summary}${replay}${at}`;
  }
  return `<aside id="hx-panel" class="tl-panel" aria-label="History">${grip}<div class="tl-peek">${peek}</div><div id="hx-panel-more" class="tl-more">${more}</div></aside>`;
}

/** The stage's one polite status region (UX-26): what the shell last said (Copy as Markdown's result). */
const tlStatus = (t) => `<p id="hx-status" class="meta hx-status" role="status">${esc(t.status ?? "")}</p>`;

/**
 * The stage's time parts: t { history, teaser, frames (the loader's answer for the link's range, none while it
 * is read), last (the frames last drawn), page, at (the link's playhead), draft ({ a, b, at } the keys hold),
 * sheet ("side", "peek" or "open"), sel, drill (the summary's open keys), status, openHead (HEAD as the range was first
 * read, for the extend line), canMute (Mute may be drawn), canReplay (Replay may be drawn), replay (the newest replay run the page
 * knows of, or null), now (Now's flags by key, the Code tab's answer's `now`), pulses (the touched-file pulses started so far) }, ctx { nowHref,
 * rangeHref(from, to, at?), href(focus, { only, sel }) } → { strip, panel, status, data }.
 */
export function tlParts(t, ctx) {
  if (!t.history) {
    const teaser = tlTeaserOf(t.teaser);
    const href = teaser ? ctx.rangeHref(teaser.from, teaser.to) : ctx.rangeHref(null, "HEAD");
    const strip = `<div class="tl" data-state="collapsed"><div class="tl-main"><a id="tl-open" href="${esc(href)}">History</a><span class="tl-head-end meta">Now</span></div></div>`;
    return { strip, panel: tlPanel(t, ctx, null, null), status: tlStatus(t), data: /** @type {Record<string, string>} */ ({ time: "now", sheet: t.sheet }), style: pbMotionStyle(!!t.reduced) };
  }
  const frames = t.frames ?? t.last;
  /** @type {Record<string, string>} */
  const data = { time: "history" };
  const strip = frames?.strip;
  const pc = tlPlayCtx(t);
  let html;
  if (strip) {
    Object.assign(data, { from: frames.range.from.sha, to: frames.range.to.sha, at: strip.cols.sha[pc.at] });
    html = tlOpen(strip, pc, t, ctx);
  } else html = `<div class="tl-main"><p class="meta tl-wait">${esc(tlReadiness(frames, t.page))}</p>${tlNow(ctx)}</div>`;
  data.sheet = t.sheet;
  if (!t.frames) data.reading = "1";
  if (t.play?.buffering) data.buffering = "true";
  if (t.pulses) data.pulses = String(t.pulses);
  return { strip: `<div class="tl" data-state="open">${html}</div>`, panel: tlPanel(t, ctx, t.frames, pc), status: tlStatus(t), data, style: pbMotionStyle(!!t.reduced) };
}
