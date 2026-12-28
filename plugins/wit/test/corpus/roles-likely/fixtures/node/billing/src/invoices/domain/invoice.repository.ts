import { Invoice } from "./invoice.entity";
import { InvoiceId } from "./invoice-id";

export abstract class InvoiceRepository {
  abstract findById(id: InvoiceId): Promise<Invoice | null>;
  abstract nextNumber(year: number): Promise<number>;
  abstract save(invoice: Invoice): Promise<void>;
}
