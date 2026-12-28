import { Repository } from '../../shared/domain/repository';
import { Order } from './order.aggregate';

export interface OrderRepository extends Repository<Order> {
  findByCustomer(customerId: string): Promise<Order[]>;
}

export const ORDER_REPOSITORY = Symbol('OrderRepository');
