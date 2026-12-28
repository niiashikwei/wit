namespace Ordering.Domain.AggregatesModel.OrderAggregate;

using Ordering.Domain.SeedWork;

public class OrderStatus : Enumeration
{
    public static OrderStatus Submitted = new(1, nameof(Submitted).ToLowerInvariant());

    public OrderStatus(int id, string name) : base(id, name) { }
}
