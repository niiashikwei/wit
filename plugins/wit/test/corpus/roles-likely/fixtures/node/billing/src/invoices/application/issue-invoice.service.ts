import { Injectable } from "@nestjs/common";
import { Invoice } from "../domain/invoice.entity";
import { InvoiceId } from "../domain/invoice-id";
import { InvoiceRepository } from "../domain/invoice.repository";
import { TaxCalculatorService } from "../domain/tax-calculator.service";
import { InvoiceNumber } from "../domain/value-objects/invoice-number";

@Injectable()
export class IssueInvoiceService {
  constructor(
    private readonly invoices: InvoiceRepository,
    private readonly taxes: TaxCalculatorService,
  ) {}

  async issue(id: string, net: number, country: string): Promise<Invoice> {
    const year = new Date().getFullYear();
    const seq = await this.invoices.nextNumber(year);
    const invoice = new Invoice(new InvoiceId(id), InvoiceNumber.parse(`${year}-${seq}`), net, this.taxes.rateFor(country, false));
    await this.invoices.save(invoice);
    return invoice;
  }
}
