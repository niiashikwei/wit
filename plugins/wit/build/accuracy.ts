/**
 * The one accuracy gate (DEF-6, plan §Accuracy). Every detector family's held-out result and the sim's
 * accuracy checks call `accuracyGate`, so its numbers are stated once, here.
 *
 * - **Detector:** recall = TP / positives and precision = TP / (TP + FP); each passes when its Wilson 95%
 *   lower bound is at least 0.90, precision's taken at n = TP + FP. With n under 150 precision reads
 *   "not enough predictions", a fail and not a skip. Point estimates are reported, not gated.
 * - **Proxy** ("likely"): precision ≥ 0.8 and recall ≥ 0.7 on the point estimates, once the corpus holds
 *   at least 40 positives and 40 negatives.
 *
 * `scoreCorpus` turns a corpus's labels (`expect.json`) and what a detector found per fixture into the
 * counts the gate takes, with each framework's counts beside them (reported, not gated). The corpus
 * layout, what a corpus must hold to be scored at all, is `build/corpus-layout.ts`.
 */

/** The two-sided 95% normal quantile. */
export const Z95 = 1.959963984540054;
export const DETECTOR_FLOOR = 0.9;
export const MIN_PREDICTIONS = 150;
export const PROXY = { precision: 0.8, recall: 0.7, labels: 40 } as const;

/** The Wilson score interval's lower bound for k successes in n trials (0 when n is 0). */
export function wilsonLower(k: number, n: number, z = Z95): number {
  if (n === 0) return 0;
  const p = k / n;
  const z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
}

export type Counts = { positives: number; negatives?: number; tp: number; fp: number };
export type GateKind = "detector" | "proxy";
export type Gate = {
  kind: GateKind;
  pass: boolean;
  recall: { value: number | null; lower: number | null; pass: boolean };
  precision: { value: number | null; lower: number | null; n: number; pass: boolean };
  /** Why it fails, one line each; empty when it passes. */
  reasons: string[];
};

const ratio = (k: number, n: number) => (n === 0 ? null : k / n);

/** Whether `c` meets the detector gate (the default) or a proxy's floors, and why not. */
export function accuracyGate(c: Counts, kind: GateKind = "detector"): Gate {
  const reasons: string[] = [];
  const n = c.tp + c.fp;
  const recall = ratio(c.tp, c.positives);
  const precision = ratio(c.tp, n);
  if (kind === "proxy") {
    const negatives = c.negatives ?? 0;
    const labelled = c.positives >= PROXY.labels && negatives >= PROXY.labels;
    if (!labelled) reasons.push(`not enough labels: ${c.positives} positives and ${negatives} negatives, of the ${PROXY.labels} each a proxy needs`);
    const recallPass = recall !== null && recall >= PROXY.recall;
    if (recall !== null && !recallPass) reasons.push(`recall ${recall.toFixed(3)} is below ${PROXY.recall.toFixed(2)}`);
    const precisionPass = precision !== null && precision >= PROXY.precision;
    if (precision === null) reasons.push("no predictions");
    else if (!precisionPass) reasons.push(`precision ${precision.toFixed(3)} is below ${PROXY.precision.toFixed(2)}`);
    return {
      kind,
      pass: labelled && recallPass && precisionPass,
      recall: { value: recall, lower: null, pass: recallPass },
      precision: { value: precision, lower: null, n, pass: precisionPass },
      reasons,
    };
  }
  const recallLower = recall === null ? null : wilsonLower(c.tp, c.positives);
  const precisionLower = precision === null ? null : wilsonLower(c.tp, n);
  const recallPass = recallLower !== null && recallLower >= DETECTOR_FLOOR;
  if (recallLower === null) reasons.push("no labelled positives");
  else if (!recallPass) reasons.push(`recall's 95% lower bound ${recallLower.toFixed(3)} is below ${DETECTOR_FLOOR.toFixed(2)}`);
  const enough = n >= MIN_PREDICTIONS;
  const precisionPass = enough && precisionLower! >= DETECTOR_FLOOR;
  if (!enough) reasons.push(`not enough predictions: ${n} of the ${MIN_PREDICTIONS} precision needs`);
  else if (!precisionPass) reasons.push(`precision's 95% lower bound ${precisionLower!.toFixed(3)} is below ${DETECTOR_FLOOR.toFixed(2)}`);
  return {
    kind,
    pass: recallPass && precisionPass,
    recall: { value: recall, lower: recallLower, pass: recallPass },
    precision: { value: precision, lower: precisionLower, n, pass: precisionPass },
    reasons,
  };
}

/** A corpus's labels (`test/corpus/<family>/expect.json`): each positive one entity by its match key, each negative a planted lookalike. */
export type CorpusExpect = {
  family: string;
  gate: GateKind;
  positives: { fixture: string; framework: string; key: string }[];
  negatives: { fixture: string; framework: string; what: string }[];
};
export type Miss = { fixture: string; key: string };

/** The negatives once each: a lookalike listed twice in one fixture with the same `what` is one lookalike. */
export function distinctNegatives<N extends { fixture: string; what: string }>(negatives: N[]): N[] {
  const seen = new Set<string>();
  return negatives.filter((n) => !seen.has(`${n.fixture}\0${n.what}`) && Boolean(seen.add(`${n.fixture}\0${n.what}`)));
}
export type Score = Required<Counts> & { byFramework: Record<string, Required<Counts>>; missed: Miss[]; extra: Miss[] };

/**
 * TP and FP per fixture: a key found in a fixture is a TP when a positive of that fixture has it, else an
 * FP (a key found twice in one fixture counts once). A fixture's framework is its labels'; keys found in
 * a fixture no label names count under "unlabelled". Negatives count once each (`distinctNegatives`).
 */
export function scoreCorpus(expect: CorpusExpect, found: Record<string, string[]>): Score {
  const byFramework: Record<string, Required<Counts>> = {};
  const counts = (fw: string) => (byFramework[fw] ??= { positives: 0, negatives: 0, tp: 0, fp: 0 });
  const frameworkOf = new Map<string, string>();
  const wanted = new Map<string, Set<string>>();
  for (const p of expect.positives) {
    frameworkOf.set(p.fixture, p.framework);
    wanted.set(p.fixture, (wanted.get(p.fixture) ?? new Set()).add(p.key));
    counts(p.framework).positives++;
  }
  for (const n of distinctNegatives(expect.negatives)) {
    if (!frameworkOf.has(n.fixture)) frameworkOf.set(n.fixture, n.framework);
    counts(n.framework).negatives++;
  }
  const hit = new Set<string>();
  const extra: Miss[] = [];
  for (const fixture of Object.keys(found).sort()) {
    const fw = counts(frameworkOf.get(fixture) ?? "unlabelled");
    for (const key of new Set(found[fixture])) {
      if (wanted.get(fixture)?.has(key)) (fw.tp++, hit.add(`${fixture}\0${key}`));
      else (fw.fp++, extra.push({ fixture, key }));
    }
  }
  const missed = expect.positives.filter((p) => !hit.has(`${p.fixture}\0${p.key}`)).map(({ fixture, key }) => ({ fixture, key }));
  const total = (k: keyof Required<Counts>) => Object.values(byFramework).reduce((a, c) => a + c[k], 0);
  return { positives: total("positives"), negatives: total("negatives"), tp: total("tp"), fp: total("fp"), byFramework, missed, extra };
}
