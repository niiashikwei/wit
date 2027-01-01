/**
 * Moves the account's home, as the data guard reads it (`os.userInfo()`, PRIV-7), to a decoy folder, so a
 * test of the guard can ask for "the real folder" without ever naming the account's own. Loaded as a
 * preload (`node --import`), it moves it to the folder WIT_FAKE_ACCOUNT names.
 */
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";

const account = os.userInfo;

/** From now on in this process, the account's home is `homedir`. */
export function fakeAccount(homedir: string) {
  os.userInfo = (() => ({ ...account(), homedir })) as typeof os.userInfo;
  syncBuiltinESMExports();
}

if (process.env.WIT_FAKE_ACCOUNT) fakeAccount(process.env.WIT_FAKE_ACCOUNT);
