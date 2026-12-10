/**
 * Whether the Classic pin (test/fixtures/classic-views.json) may be rewritten. WIT_UPDATE_SNAPSHOT
 * asks for it; on CI that is refused, since a re-pin there would turn any change to Classic green.
 * Locally it writes, with a loud notice to review the diff before committing.
 */
type Env = Record<string, string | undefined>;

const isCI = (v: string | undefined) => !!v && !["0", "false"].includes(v.toLowerCase());

export function repinMode(env: Env): { write: boolean; notice: string | null } {
  if (!env.WIT_UPDATE_SNAPSHOT) return { write: false, notice: null };
  if (isCI(env.CI)) throw new Error("WIT_UPDATE_SNAPSHOT is refused in CI: re-pin Classic on purpose, locally, and commit the reviewed snapshot.");
  return {
    write: true,
    notice: "\n*** RE-PINNING Classic: test/fixtures/classic-views.json is being rewritten from today's output (WIT_UPDATE_SNAPSHOT). Review the diff before committing. ***\n",
  };
}
