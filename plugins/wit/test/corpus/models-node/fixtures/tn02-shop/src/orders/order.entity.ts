import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from "typeorm";
import { Customer } from "./customer.entity";
import { OrderLine } from "./order-line.entity";

export enum OrderStatus {
  Pending = "pending",
  Paid = "paid",
  Shipped = "shipped",
}

@Entity("orders")
export class Order {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "placed_at", type: "timestamptz" })
  placedAt!: Date;

  @Column({ type: "enum", enum: OrderStatus, default: OrderStatus.Pending })
  status!: OrderStatus;

  @ManyToOne(() => Customer, (c) => c.orders, { eager: true })
  @JoinColumn({ name: "customer_id", referencedColumnName: "id" })
  customer!: Customer;

  @OneToMany(() => OrderLine, (l) => l.order, { cascade: true })
  lines!: OrderLine[];

  @Column({ name: "total_cents", type: "int" })
  totalCents!: number;
}
