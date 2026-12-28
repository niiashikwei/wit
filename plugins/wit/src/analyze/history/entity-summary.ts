/**
 * History's API, Data and (2.15, ARCH-41) Infra sections as entities (ARCH-38, plan §5), pure: what a range's entities at A and B and its
 * changes (`entityChangesIn`, read in answer.ts) say, counted and told.
 *
 * - **API** counts endpoints; an OpenAPI operation and a code endpoint are one endpoint when their method and
 *   resolved path agree (`matchKey`: path parameters compared by place, so `:id`, `{id}` and `<int:id>` are alike),
 *   shown in the code's form with the sources that declare it.
 * - **Data** counts tables; its items are the tables and columns the migrations, replayed in order, changed.
 * - **Infra** counts its CI jobs, Docker stages, compose services and Terraform resources, each told by its file and key.
 * - **Each item** is added, changed or removed by its state at A against B, with the commit that made it so (an
 *   endpoint merged from several: the first that added it, the last that changed or removed it), ranked added,
 *   removed, changed, then endpoint, table, column, then by commit and key. A rename is a change ("renamed from"), an
 *   endpoint whose mount moved among them (its eid kept, its path not);
 *   a removed table or column is a Data event, named by the migrations its commit added or changed.
 */
import { pathClass } from "./path-class.ts";
import type { FileChange, Shown } from "./summary.ts";

export type EntityKind = "endpoint" | "table" | "column" | "job" | "stage" | "service" | "resource";
export type EntitySection = "api" | "data" | "infra";
/** An entity at one end of a range: its eid, kind, Map key (`api:…`, `db:…`), label and, for an endpoint, its source. */
export type RangeEntity = { eid: string; kind: EntityKind; key: string; label: string; source: "code" | "openapi" | null };
/** An entity the range changed: its state at B (at A when removed), class, the commit that made it so, and its label at A when that differs. */
export type EntityDelta = RangeEntity & { class: "added" | "changed" | "removed"; pos: number; commit: Shown; was: string | null };
/** What the summary reads entities from (null until the fold has reached B); `notes`, the schema replay's at B, worded (notes.ts). */
export type EntityInput = { a: RangeEntity[]; b: RangeEntity[]; changes: EntityDelta[]; last: Shown | null; notes?: string[] };

/** An entity change as the summary lists it. */
export type EntityItem = {
  rank: number;
  section: EntitySection;
  key: string;
  kind: EntityKind;
  label: string;
  class: EntityDelta["class"];
  /** An endpoint's sources (code, OpenAPI); none for a table or column. */
  sources: ("code" | "openapi")[];
  was: string | null;
  /** A removed table or column: a destructive migration. */
  event: boolean;
  /** The migrations its commit added or changed. */
  migrations: string[];
  commit: Shown;
  story: string;
};

/** Each section's kinds, and the kinds its count counts. */
const SECTION_OF: Record<EntityKind, EntitySection> = { endpoint: "api", table: "data", column: "data", job: "infra", stage: "infra", service: "infra", resource: "infra" };
const COUNTED: Record<EntitySection, readonly EntityKind[]> = { api: ["endpoint"], data: ["table"], infra: ["job", "stage", "service", "resource"] };
const CLASS_ORDER = { added: 0, removed: 1, changed: 2 } as const;
const KIND_ORDER: Record<EntityKind, number> = { endpoint: 0, table: 1, column: 2, job: 3, service: 4, stage: 5, resource: 6 };
/** Each kind as a story says it. */
const KIND_WORD: Record<EntityKind, string> = { endpoint: "endpoint", table: "table", column: "column", job: "CI job", stage: "Docker stage", service: "compose service", resource: "Terraform resource" };

/** What two entities are one by: an endpoint's method and resolved path, its parameters by place; a table's or column's eid. */
export function matchKey(e: RangeEntity): string {
  if (e.kind !== "endpoint") return e.eid;
  return e.label.replace(/:[A-Za-z_][\w]*|\{[^/}]*\}|<[^/>]*>/g, "{}");
}

/** How many of a section's counted kind the list holds, endpoints merged. */
export function entityCount(list: readonly RangeEntity[], section: EntitySection): number {
  return new Set(list.filter((e) => COUNTED[section].includes(e.kind)).map(matchKey)).size;
}

const group = <T extends RangeEntity>(list: readonly T[]) => {
  const m = new Map<string, T[]>();
  for (const e of list) m.set(matchKey(e), [...(m.get(matchKey(e)) ?? []), e]);
  return m;
};
/** The one a group is shown as: its code entity first. */
const shownAs = (list: readonly RangeEntity[]) => list.find((e) => e.source !== "openapi") ?? list[0]!;
const short = (sha: string) => sha.slice(0, 7);
/** A rename's old name: its last part when only that changed (a column in the same table), else whole. */
function oldName(was: string, now: string): string {
  const cut = (s: string) => s.slice(0, s.lastIndexOf(".") + 1);
  return cut(was) !== "" && cut(was) === cut(now) ? was.slice(cut(was).length) : was;
}
const SOURCES: Record<string, string> = { "code,openapi": " (code and OpenAPI)", openapi: " (OpenAPI)" };

function storyOf(i: Omit<EntityItem, "rank" | "story">): string {
  const verb = i.class === "changed" && i.was !== null ? `renamed from ${oldName(i.was, i.label)}` : i.class;
  const event = i.event ? `: a Data event${i.migrations.length ? `, by ${i.migrations.join(", ")}` : ""}` : "";
  return `${KIND_WORD[i.kind]} ${i.label} ${verb} in ${short(i.commit.sha)}${SOURCES[i.sources.join(",")] ?? ""}${event}`;
}

/** Each entity the range changed, merged and ranked (see the header); `files` the range's file changes, for the migrations a commit added or changed. */
export function entityItems(input: EntityInput, files: readonly FileChange[]): EntityItem[] {
  const [atA, atB] = [group(input.a), group(input.b)];
  const items = [...group(input.changes)].map(([match, changes]) => {
    // At A by its match key, else by its eid: an endpoint whose mount moved keeps its eid, not its path (a rename).
    const eids = new Set(changes.map((c) => c.eid));
    const byEid = input.a.filter((e) => eids.has(e.eid));
    const [a, b] = [atA.get(match) ?? (byEid.length ? byEid : undefined), atB.get(match)];
    const cls: EntityDelta["class"] = !a ? "added" : !b ? "removed" : "changed";
    const which = cls === "added" ? changes.filter((c) => c.class === "added").reduce((x, y) => (y.pos < x.pos ? y : x)) : changes.reduce((x, y) => (y.pos > x.pos ? y : x));
    const rep = shownAs(b ?? a!);
    const sources = [...new Set((b ?? a!).map((e) => e.source).filter((s) => s !== null))].sort();
    const was = changes.length === 1 && cls === "changed" ? which.was : null;
    const section = SECTION_OF[rep.kind];
    const event = section === "data" && cls === "removed";
    const migrations = files.filter((f) => f.sha === which.commit.sha && f.change !== "removed" && pathClass(f.path) === "data").map((f) => f.path);
    const item = { section, key: rep.key, kind: rep.kind, label: rep.label, class: cls, sources, was, event, migrations: event ? migrations : [], commit: which.commit, pos: which.pos };
    return { ...item, story: storyOf(item) };
  });
  items.sort((x, y) => CLASS_ORDER[x.class] - CLASS_ORDER[y.class] || KIND_ORDER[x.kind] - KIND_ORDER[y.kind] || x.pos - y.pos || Number(x.key > y.key) - Number(x.key < y.key));
  return items.map(({ pos: _pos, ...i }, k) => ({ ...i, rank: k + 1 }));
}
