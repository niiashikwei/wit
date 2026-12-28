export class Money {
  private constructor(
    readonly cents: number,
    readonly currency: string,
  ) {}

  static zero(currency: string): Money {
    return new Money(0, currency);
  }

  plus(other: Money): Money {
    if (other.currency !== this.currency) throw new Error("currency mismatch");
    return new Money(this.cents + other.cents, this.currency);
  }

  times(n: number): Money {
    return new Money(this.cents * n, this.currency);
  }
}
