namespace Ordering.Domain.AggregatesModel.OrderAggregate;

using Ordering.Domain.SeedWork;

public class Order : Entity, IAggregateRoot
{
    public DateTime OrderDate { get; private set; }
    public Address Address { get; private set; }
    public int? BuyerId { get; private set; }
    public OrderStatus OrderStatus { get; private set; }

    private readonly List<OrderItem> _orderItems;
    public IReadOnlyCollection<OrderItem> OrderItems => _orderItems.AsReadOnly();

    protected Order()
    {
        _orderItems = new List<OrderItem>();
    }
}
