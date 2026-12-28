import { IApplicationService } from '../../core/ddd';
import { InvoiceRepository } from '../domain/invoice-repository';

export type IssueInvoiceInput = { customerId: string; lines: { description: string; cents: number }[] };

export class IssueInvoice implements IApplicationService<IssueInvoiceInput, string> {
  constructor(private readonly invoices: InvoiceRepository) {}

  async execute(input: IssueInvoiceInput): Promise<string> {
    const number = await this.invoices.nextNumber();
    return String(number) + input.customerId;
  }
}
