import { Column, Entity, ManyToOne, PrimaryColumn } from "typeorm";
import { Invoice } from "./invoice.entity";

@Entity()
export class Receipt {
  @PrimaryColumn()
  code: string;

  @Column({ comment: "issued @Column() by till" })
  till: number;

  @ManyToOne(() => Invoice, { createForeignKeyConstraints: false })
  invoice: Invoice;
}
