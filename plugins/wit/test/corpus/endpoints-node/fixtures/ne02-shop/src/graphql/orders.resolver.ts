import { Mutation, Query, Resolver } from '@nestjs/graphql';
import { Order } from './order.model';

@Resolver(() => Order)
export class OrdersResolver {
  @Query(() => [Order])
  orders() {
    return [];
  }

  @Mutation(() => Order)
  placeOrder() {
    return {};
  }
}
