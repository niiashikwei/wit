import { Order } from "../model/order";
import { OrderId } from "../model/order-id";

export interface OrderRepository {
  byId(id: OrderId): Promise<Order | undefined>;
  save(order: Order): Promise<void>;
  nextId(): OrderId;
}
