namespace Ordering.UnitTests.Builders;

using Ordering.Domain.AggregatesModel.OrderAggregate;

public class FakeOrderRepository : IOrderRepository
{
    public IUnitOfWork UnitOfWork => null;

    public Order Add(Order order) => order;

    public void Update(Order order) { }

    public Task<Order> GetAsync(int orderId) => Task.FromResult<Order>(null);
}
