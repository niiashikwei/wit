import { IQuery, IQueryHandler, QueryHandler } from '@nestjs/cqrs';

export class GetOrderQuery implements IQuery {
  constructor(public readonly orderId: string) {}
}

@QueryHandler(GetOrderQuery)
export class GetOrderHandler implements IQueryHandler<GetOrderQuery> {
  async execute(query: GetOrderQuery) {
    return { id: query.orderId };
  }
}
