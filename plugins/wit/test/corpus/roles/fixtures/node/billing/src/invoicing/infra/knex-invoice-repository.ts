import type { Knex } from 'knex';
import { Invoice, InvoiceNumber } from '../domain/invoice';
import { InvoiceRepository } from '../domain/invoice-repository';

export class KnexInvoiceRepository implements InvoiceRepository {
  constructor(private readonly db: Knex) {}

  async byId(id: InvoiceNumber): Promise<Invoice | undefined> {
    return this.db('invoices').where({ id: id.value }).first();
  }

  async save(invoice: Invoice): Promise<void> {
    await this.db('invoices').insert(invoice);
  }

  async nextNumber(): Promise<InvoiceNumber> {
    return this.db('invoice_numbers').max('n');
  }
}
