import {
  Column,
  Entity,
  Generated,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
  RelationId,
  VirtualColumn,
} from "typeorm";

@Entity({ name: "order_records" })
@Index("ix_order_records_customer", ["customerRef"])
export class OrderRecord {
  @PrimaryColumn("uuid")
  id: string;

  @Column({ name: "customer_ref" })
  customerRef: string;

  @Column()
  @Generated("increment")
  sequence: number;

  @Column({ type: "jsonb" })
  snapshot: unknown;

  @VirtualColumn({ query: (alias) => `SELECT COUNT(*) FROM order_line_records WHERE order_id = ${alias}.id` })
  lineCount: number;

  @OneToMany(() => OrderLineRecord, (line) => line.order)
  lines: OrderLineRecord[];
}

@Entity({ name: "order_line_records" })
export class OrderLineRecord {
  @PrimaryColumn("uuid")
  id: string;

  @ManyToOne(() => OrderRecord, (order) => order.lines)
  @JoinColumn({ name: "order_id" })
  order: OrderRecord;

  @RelationId((line: OrderLineRecord) => line.order)
  orderId: string;

  @Column()
  sku: string;

  @Column("int")
  qty: number;
}
