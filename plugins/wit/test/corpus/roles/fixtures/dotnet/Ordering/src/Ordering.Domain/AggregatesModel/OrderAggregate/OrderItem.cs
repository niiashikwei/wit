namespace Ordering.Domain.AggregatesModel.OrderAggregate;

using Ordering.Domain.SeedWork;

public class OrderItem : Entity
{
    public string ProductName { get; private set; }
    public decimal UnitPrice { get; private set; }
    public int Units { get; private set; }
}
