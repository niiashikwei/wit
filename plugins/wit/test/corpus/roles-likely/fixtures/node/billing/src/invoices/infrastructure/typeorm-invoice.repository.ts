import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Invoice } from "../domain/invoice.entity";
import { InvoiceId } from "../domain/invoice-id";
import { InvoiceRepository } from "../domain/invoice.repository";
import { InvoiceRow } from "./invoice.row";

@Injectable()
export class TypeOrmInvoiceRepository extends InvoiceRepository {
  constructor(@InjectRepository(InvoiceRow) private readonly rows: Repository<InvoiceRow>) {
    super();
  }

  async findById(id: InvoiceId): Promise<Invoice | null> {
    const row = await this.rows.findOneBy({ id: id.value });
    return row ? row.toDomain() : null;
  }

  async nextNumber(year: number): Promise<number> {
    return (await this.rows.countBy({ year })) + 1;
  }

  async save(invoice: Invoice): Promise<void> {
    await this.rows.save(InvoiceRow.from(invoice));
  }
}
