import { InvoiceRepository } from '../../src/invoicing/domain/invoice-repository';

export class FakeInvoiceRepository implements InvoiceRepository {
  async byId() { return undefined; }
  async save() {}
  async nextNumber() { return undefined as never; }
}
