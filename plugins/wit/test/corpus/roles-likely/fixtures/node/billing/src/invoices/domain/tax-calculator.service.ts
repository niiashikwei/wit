import { TaxRate } from "./value-objects/tax-rate";

export class TaxCalculatorService {
  rateFor(country: string, b2b: boolean): TaxRate {
    if (b2b) return new TaxRate(0);
    return new TaxRate(country === "DE" ? 19 : 20);
  }
}
