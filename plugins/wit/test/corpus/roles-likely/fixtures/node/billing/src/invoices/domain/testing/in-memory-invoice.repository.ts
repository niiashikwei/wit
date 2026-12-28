import { Invoice } from "../invoice.entity";
import { InvoiceId } from "../invoice-id";
import { InvoiceRepository } from "../invoice.repository";

/** For unit tests only. */
export class InMemoryInvoiceRepository extends InvoiceRepository {
  private readonly items = new Map<string, Invoice>();
  async findById(id: InvoiceId) {
    return this.items.get(id.value) ?? null;
  }
  async nextNumber() {
    return this.items.size + 1;
  }
  async save(i: Invoice) {
    this.items.set(i.id.value, i);
  }
}
