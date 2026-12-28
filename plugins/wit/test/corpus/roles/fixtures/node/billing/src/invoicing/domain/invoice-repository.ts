import { IRepository } from '../../core/repository';
import { Invoice, InvoiceNumber } from './invoice';

export interface InvoiceRepository extends IRepository<Invoice, InvoiceNumber> {
  nextNumber(): Promise<InvoiceNumber>;
}
