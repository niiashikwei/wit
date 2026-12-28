import { Order, OrderId } from "../../domain/order";
import type { OrderRecord } from "./order.record";

export const toDomain = (record: OrderRecord): Order => Order.create(new OrderId(record.id));
