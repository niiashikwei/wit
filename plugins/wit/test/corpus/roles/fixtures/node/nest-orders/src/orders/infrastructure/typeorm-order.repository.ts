import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { OrderRepository } from '../domain/order.repository';
import { Order } from '../domain/order.aggregate';
import { OrderRecord } from './order.record';

@Injectable()
export class TypeOrmOrderRepository implements OrderRepository {
  constructor(@InjectRepository(OrderRecord) private readonly rows: Repository<OrderRecord>) {}

  async save(order: Order): Promise<void> {
    await this.rows.save(this.toRecord(order));
  }

  async byId(id: string): Promise<Order | null> {
    const row = await this.rows.findOneBy({ id });
    return row ? this.toDomain(row) : null;
  }

  async findByCustomer(customerId: string): Promise<Order[]> {
    return (await this.rows.findBy({ customerId })).map((r) => this.toDomain(r));
  }

  private toRecord(order: Order): OrderRecord {
    return Object.assign(new OrderRecord(), order);
  }

  private toDomain(row: OrderRecord): Order {
    return row as unknown as Order;
  }
}
