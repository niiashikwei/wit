import { InvoiceId } from "./invoice-id";
import { InvoiceNumber } from "./value-objects/invoice-number";
import { TaxRate } from "./value-objects/tax-rate";

export class Invoice {
  private paidAt?: Date;

  constructor(
    readonly id: InvoiceId,
    readonly number: InvoiceNumber,
    private net: number,
    private readonly tax: TaxRate,
  ) {}

  gross(): number {
    return this.tax.apply(this.net);
  }

  markPaid(at: Date): void {
    if (this.paidAt) throw new Error("already paid");
    this.paidAt = at;
  }
}
