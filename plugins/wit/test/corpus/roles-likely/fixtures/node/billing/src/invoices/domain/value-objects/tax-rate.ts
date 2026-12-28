export class TaxRate {
  constructor(readonly percent: number) {
    if (percent < 0 || percent > 100) throw new RangeError("tax rate");
  }

  apply(net: number): number {
    return Math.round(net * (1 + this.percent / 100));
  }
}
