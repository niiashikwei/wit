import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';

@Injectable()
export class OrdersService {
  constructor(private readonly commands: CommandBus, private readonly queries: QueryBus) {}
}
