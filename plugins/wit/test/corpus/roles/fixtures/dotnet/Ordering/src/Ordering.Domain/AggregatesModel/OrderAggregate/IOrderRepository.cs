namespace Ordering.Domain.AggregatesModel.OrderAggregate;

using Ordering.Domain.SeedWork;

public interface IOrderRepository : IRepository<Order>
{
    Order Add(Order order);

    void Update(Order order);

    Task<Order> GetAsync(int orderId);
}
