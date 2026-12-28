import { DataSource, Repository } from "typeorm";
import { Order, OrderStatus } from "./order.entity";

export class OrderService {
  private readonly orders: Repository<Order>;

  constructor(private readonly db: DataSource) {
    this.orders = db.getRepository(Order);
  }

  pending(): Promise<Order[]> {
    return this.orders
      .createQueryBuilder("order")
      .leftJoinAndSelect("order.lines", "line")
      .where("order.status = :status", { status: OrderStatus.Pending })
      .getMany();
  }

  async invoiceTotals(): Promise<unknown[]> {
    return this.db.query("SELECT invoice_id, SUM(amount) AS total FROM invoices GROUP BY invoice_id");
  }
}
