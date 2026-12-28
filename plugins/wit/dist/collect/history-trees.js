/**
 * Tier 0's tree listings (DATA-15): `git ls-tree -r -l -z --full-tree <rev>`, every file and its size,
 * streamed and parsed as git gives it. Read whole, xl's 100,000-file tree is an 8.5 MB answer, held
 * twice (its pieces, then one buffer) in memory the filler never got back (PERF-8's filler RSS).
 */
                                                           

/** A tree's regular file (100644, 100755): path, blob and size (none when git doesn't have the blob). */
                                                                       

/** The tree's regular file `e` names (one `ls-tree -l -z` entry, `<mode> <type> <oid> <size>\t<path>`), or null for any other entry. */
function entry(e        )               {
  const m = /^(\d+) \S+ ([0-9a-f]+) +(\S+)\t([\s\S]+)$/.exec(e) ;
  if (!m[1] .startsWith("100")) return null;
  return { path: m[4] , oid: m[2] , size: /^\d+$/.test(m[3] ) ? Number(m[3]) : null };
}

/** A tree being listed: its regular files so far; `handle.done` settles once git has exited and all it gave is parsed. */
                           
                       
                   
 

/**
 * Starts listing `rev`'s tree, its entries parsed as they come: an entry cut between pieces is kept until its end
 * arrives (with -z every entry ends in a NUL, so a whole listing leaves nothing over).
 */
export function readTree(stream           , root        , rev        )           {
  let rest = "";
  const entries          = [];
  const handle = stream(root, ["ls-tree", "-r", "-l", "-z", "--full-tree", rev], (text) => {
    const parts = (rest + text).split("\0");
    rest = parts.pop() ;
    for (const p of parts) {
      const e = entry(p);
      if (e) entries.push(e);
    }
  });
  return { handle, entries };
}
