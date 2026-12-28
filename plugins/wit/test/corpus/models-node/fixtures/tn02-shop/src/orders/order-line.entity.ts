import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { Product } from "../catalog/product.entity";
import { Order } from "./order.entity";

@Entity("order_lines")
export class OrderLine {
  @PrimaryColumn({ name: "order_id", type: "uuid" })
  orderId!: string;

  @PrimaryColumn({ name: "line_no", type: "int" })
  lineNo!: number;

  @ManyToOne(() => Order, (o) => o.lines, { onDelete: "CASCADE" })
  @JoinColumn({ name: "order_id" })
  order!: Order;

  @ManyToOne(() => Product)
  @JoinColumn({ name: "product_id", referencedColumnName: "id" })
  product!: Product;

  @Column("int")
  quantity!: number;
}
