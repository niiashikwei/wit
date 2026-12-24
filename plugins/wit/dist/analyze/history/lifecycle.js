/**
 * A flag's lifecycle in a range (ARCH-26, §3), from the fold's spans: a flag's lifetimes are its spans
 * joined end to start (a severity change ends one span and opens the next at the same commit), and in
 * (A, B] it is
 * - introduced: it holds at B and its lifetime started in (A, B];
 * - reintroduced: the same, after a lifetime of it closed in (A, B];
 * - worse: it holds at A and B in one lifetime, higher at B, worse since its latest rise in (A, B];
 * - carried: it holds at A and B in one lifetime, not worse;
 * - fixed: it held at A and not at B, at the commit that ended it.
 * Events (git-proxy TDD, guardrails, the design breach) are the overlay's (evidence.ts), never spans.
 *
 * A cycle that closes and later opens again with the same members is minted a new fid by the fold (a
 * born component inherits only from one that died in the same commit); here it is one flag, under its
 * latest fid, so it reads reintroduced.
 */
                                                
import { getMeta } from "../../core/store.js";
import { MODULE_KEY } from "./fold-rows.js";
                                                   

/** One span of a flag: [f, t), t null while it holds. */
                                                                                                                                  
/** A flag's class in a range: its severity and attrs at B (at A for a fixed one); `at` its lifetime's start, or the commit that fixed it. */
                                                                                                                                                          

const holds = (s         , p        ) => s.f <= p && (s.t === null || s.t > p);

const CYCLES = new Set(["file-cycle", "module-cycle"]);
/** A flag's identity across fids: a cycle's is its rule and members (or modules), any other's its fid. */
function identity(s         )         {
  if (!CYCLES.has(s.rule)) return s.fid;
  const a = JSON.parse(s.attrs)                                                 ;
  return `${s.rule}\0${JSON.stringify(["modules" in a ? a.modules : a.members].flat().map(String).sort())}`;
}

/** Each flag held at A or B, classified in (A, B], by fid. `spans` are every span of those flags starting at or before B. */
export function lifecycles(spans                    , A        , B        )         {
  const by = new Map                   ();
  for (const s of spans) if (s.f <= B) (by.get(identity(s)) ?? by.set(identity(s), []).get(identity(s)) ).push(s);
  const out         = [];
  for (const list of by.values()) {
    list.sort((x, y) => x.f - y.f);
    const fid = list.at(-1) .fid;
    const iA = list.findIndex((s) => holds(s, A));
    const iB = list.findIndex((s) => holds(s, B));
    if (iA < 0 && iB < 0) continue;
    const of = (s         ) => ({ fid, family: s.family, rule: s.rule, severity: s.severity, attrs: s.attrs });
    if (iB < 0) {
      // Held at A only: fixed where the lifetime holding at A ended.
      let j = iA;
      while (list[j + 1]?.f === list[j] .t) j++;
      out.push({ ...of(list[iA] ), class: "fixed", at: list[j] .t  });
      continue;
    }
    let start = iB;
    while (start > 0 && list[start - 1] .t === list[start] .f) start--;
    const s = list[start] ;
    if (s.f > A) {
      // A lifetime that ended in (A, B]: one whose last span closes there.
      const back = list.some((x, k) => x.t !== null && x.t > A && x.t <= B && list[k + 1]?.f !== x.t);
      out.push({ ...of(list[iB] ), class: back ? "reintroduced" : "introduced", at: s.f });
    } else if (list[iB] .severity > list[iA] .severity) {
      let since = iB;
      while (list[since] .severity <= list[since - 1] .severity) since--;
      out.push({ ...of(list[iB] ), class: "worse", at: s.f, worseSince: list[since] .f });
    } else out.push({ ...of(list[iB] ), class: "carried", at: s.f });
  }
  return out.sort((x, y) => (x.fid < y.fid ? -1 : 1));
}

/** Where the flags' spans are: the file findings', and the module findings' under the fold's module key (none before it has one). */
export function spanTables(db              )                                                                {
  const file = { table: "finding_spans", where: "", args: [] };
  const key = getMeta(db, MODULE_KEY);
  if (key === null) return [file];
  const [root, depth, hash] = JSON.parse(key)                            ;
  return [file, { table: "module_finding_spans", where: " and root = ? and depth = ? and config_hash = ?", args: [root, depth, hash] }];
}

/** Every span, file and module findings (under the fold's module key), of the flags held at A or at B or that closed in (A, B], from their start to B. */
export function spansFor(db              , A        , B        )            {
  const cols = "fid, family, rule, severity, attrs_json as attrs, from_pos as f, to_pos as t";
  return spanTables(db).flatMap(({ table, where, args }) =>
    db
      .prepare(
        `select ${cols} from ${table} where from_pos <= ${B}${where} and fid in (select fid from ${table} where ((from_pos <= ${A} and (to_pos is null or to_pos > ${A})) or (from_pos <= ${B} and (to_pos is null or to_pos > ${B})) or (to_pos > ${A} and to_pos <= ${B}))${where})`,
      )
      .all(...args, ...args)             ,
  );
}
