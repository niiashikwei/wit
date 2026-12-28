/**
 * A path's words and whether it is test code, for the detectors that read a project's own types (`roles`,
 * CODE-29, and `roles-likely`, CODE-30), so both read a path the same way. A path's words are each folder
 * and the file name without its extension, lower-cased, whole with `.`, `-` and `_` dropped and split at
 * them (`Shop.UnitTests` is `shopunittests`, `shop` and `unittests`). Test code is the shared test-file rule
 * (`isTestFile`, core/code.ts) or a test word among the path's words: tests, specs, test doubles (mocks,
 * fakes, stubs) and their helpers. The path is read once.
 */
import { isTestFile } from "../../core/code.js";
                                          

const TEST_WORDS = new Set(
  "test tests testing spec specs unittest unittests integrationtest integrationtests functionaltests acceptancetests e2e mock mocks fake fakes stub stubs doubles testdoubles testutil testutils testhelpers testsupport testfixtures conftest".split(
    " ",
  ),
);

/** A path read once: with forward slashes, its file name, its folders' words and all its words (the file's too), none empty. */
                                                                                        

/** The words of `path`, with either slash. `work` counts the path's length. */
export function pathWords(path        , work      )            {
  work.n += path.length;
  const unix = path.replaceAll("\\", "/");
  const parts = unix.split("/");
  const file = parts.pop() ;
  const dot = file.lastIndexOf(".");
  const of = (seg        ) => {
    const low = seg.toLowerCase();
    return [low.replace(/[._-]+/g, ""), ...low.split(/[._-]+/)].filter(Boolean);
  };
  const dirs = parts.flatMap(of);
  return { unix, file, dirs, words: [...dirs, ...of(dot > 0 ? file.slice(0, dot) : file)] };
}

/** Whether a path, read by `pathWords`, is test code. */
export const isTestPath = (p           )          => p.words.some((w) => TEST_WORDS.has(w)) || isTestFile(p.unix);

/** Whether `path`, with either slash, is test code. `work` counts the path's length. */
export const inTestCode = (path        , work      )          => isTestPath(pathWords(path, work));
