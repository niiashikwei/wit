using Ordering.Domain.Events;
using Ordering.Domain.Exceptions;
using Ordering.Domain.SeedWork;

namespace Ordering.Domain.AggregatesModel.OrderAggregate;

public class Order : Entity, IAggregateRoot
{
    private readonly List<OrderItem> _orderItems = new();
    private DateTime _orderDate;

    public Address Address { get; private set; }
    public int? BuyerId { get; private set; }
    public OrderStatus OrderStatus { get; private set; }

    public IReadOnlyCollection<OrderItem> OrderItems => _orderItems.AsReadOnly();

    public Order(string userId, Address address)
    {
        Address = address;
        OrderStatus = OrderStatus.Submitted;
        _orderDate = DateTime.UtcNow;
        AddDomainEvent(new OrderStartedDomainEvent(this, userId));
    }

    public void AddOrderItem(int productId, string productName, decimal unitPrice, int units = 1)
    {
        var existing = _orderItems.SingleOrDefault(o => o.ProductId == productId);
        if (existing != null) existing.AddUnits(units);
        else _orderItems.Add(new OrderItem(productId, productName, unitPrice, units));
    }

    public void SetCancelledStatus()
    {
        if (OrderStatus == OrderStatus.Paid || OrderStatus == OrderStatus.Shipped)
            throw new OrderingDomainException("Is not possible to cancel a paid or shipped order.");
        OrderStatus = OrderStatus.Cancelled;
    }
}
