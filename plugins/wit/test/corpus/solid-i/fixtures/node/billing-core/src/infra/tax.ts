import type { TaxCalculator } from "../domain/contracts";
import type { Money } from "../domain/model";

const RATES: Record<string, number> = { DE: 0.19, FR: 0.2, GB: 0.2, NL: 0.21 };

export class EuTaxCalculator implements TaxCalculator {
  public rateFor(country: string): number {
    return RATES[country] ?? 0;
  }

  public taxOn(amount: Money, country: string): Money {
    return { cents: Math.round(amount.cents * this.rateFor(country)), currency: amount.currency };
  }

  public async validateVatId(vatId: string): Promise<boolean> {
    throw new Error("VIES lookup not implemented");
  }
}

export class UsSalesTaxCalculator implements TaxCalculator {
  constructor(private readonly table: Map<string, number>) {}
  rateFor(country: string, region?: string): number {
    if (country !== "US") return 0;
    return this.table.get(region ?? "") ?? 0;
  }
  taxOn(amount: Money, country: string): Money {
    return { cents: Math.round(amount.cents * this.rateFor(country)), currency: amount.currency };
  }
  async validateVatId(): Promise<boolean> {
    return false;
  }
}

export class ZeroTaxCalculator implements TaxCalculator {
  rateFor(): number {
    return 0;
  }
  taxOn(amount: Money): Money {
    return { cents: 0, currency: amount.currency };
  }
  async validateVatId(): Promise<boolean> {
    return true;
  }
}
