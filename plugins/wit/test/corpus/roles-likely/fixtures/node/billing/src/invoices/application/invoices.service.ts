import { Injectable, NotFoundException } from "@nestjs/common";
import { InvoiceId } from "../domain/invoice-id";
import { InvoiceRepository } from "../domain/invoice.repository";

@Injectable()
export class InvoicesService {
  constructor(private readonly invoices: InvoiceRepository) {}

  async markPaid(id: string): Promise<void> {
    const invoice = await this.invoices.findById(new InvoiceId(id));
    if (!invoice) throw new NotFoundException();
    invoice.markPaid(new Date());
    await this.invoices.save(invoice);
  }
}
