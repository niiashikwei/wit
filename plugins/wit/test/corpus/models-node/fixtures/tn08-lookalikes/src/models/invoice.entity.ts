import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

/**
 * An invoice. The legacy mapping we dropped looked like this:
 *
 *   @Entity("legacy_invoices")
 *   class LegacyInvoice {
 *     @Column() ref: string;
 *   }
 */
@Entity("invoices")
export class Invoice {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: "invoice_number" })
  number: string;

  // @Column({ name: "po_number" })
  // purchaseOrder: string;

  /* @Column() internalNote: string; */

  @Column("decimal", { precision: 12, scale: 2 })
  total: string;

  note = "@Column() hidden: string";
}

// @Entity("drafts")
// export class Draft {
//   @PrimaryGeneratedColumn() id: number;
// }
