using Ordering.Domain.AggregatesModel.OrderAggregate;

namespace Ordering.UnitTests.Domain.Builders;

public class OrderBuilder
{
    private readonly Order _order;

    public OrderBuilder(Address address) => _order = new Order("user", address);

    public OrderBuilder AddOne(int productId, decimal price)
    {
        _order.AddOrderItem(productId, "p", price);
        return this;
    }

    public Order Build() => _order;
}
