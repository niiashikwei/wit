import { Currency } from "./currency";

export class Amount {
  private constructor(readonly minor: bigint, readonly currency: Currency) {}

  static zero(code: string) {
    return new Amount(0n, new Currency(code));
  }
  add(o: Amount) {
    return new Amount(this.minor + o.minor, this.currency);
  }
  subtract(o: Amount) {
    return new Amount(this.minor - o.minor, this.currency);
  }
  lessThan(o: Amount) {
    return this.minor < o.minor;
  }
}
