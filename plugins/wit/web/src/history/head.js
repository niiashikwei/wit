// What a frames answer asks of the page about HEAD (ARCH-25, UX-26): a range to HEAD (to=HEAD, or from alone) names its
// commit once read, so the range never moves on its own; HEAD as a range was first read is kept for it, and when
// commits land after a B that was HEAD then, the extend line is said once per new HEAD. The effects (rewriting the
// link, saying a line in the stage's status region) are passed in (test/history-head.test.ts). Names carry an hx
// prefix: the page bundle shares one scope.
import { tlExtendOf, tlExtendWords } from "./timeline.js";

/** A link's range as one key. */
const hxLinkKey = (link) => JSON.stringify([link.from ?? null, link.to ?? null]);

/** HEAD's rules. fx { pin(sha12): name B's commit in the link, say(text): the status region's line }. */
export function createHead(fx) {
  let open = null;
  let extended = null;
  return {
    /** A frames answer `d` for the link's range ({from, to} as written): true when B was pinned (the link changes, so nothing else is owed). */
    frames(d, link) {
      if (d?.range?.to?.sha && (!link.to || /^head$/i.test(link.to))) {
        fx.pin(d.range.to.sha.slice(0, 12));
        return true;
      }
      const key = hxLinkKey(link);
      if (d?.head?.sha && open?.key !== key) open = { key, head: d.head.sha };
      const x = d?.strip ? tlExtendOf(d, open?.head ?? null) : null;
      if (x && extended !== d.head.sha) {
        extended = d.head.sha;
        fx.say(tlExtendWords(x));
      }
      return false;
    },
    /** HEAD as the range `link` was first read (the extend line's B), null for another range. */
    openHead: (link) => (open?.key === hxLinkKey(link) ? open.head : null),
  };
}
