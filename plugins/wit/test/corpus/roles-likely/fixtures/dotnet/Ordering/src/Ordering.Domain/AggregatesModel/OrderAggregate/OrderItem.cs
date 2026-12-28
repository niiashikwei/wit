using Ordering.Domain.Exceptions;
using Ordering.Domain.SeedWork;

namespace Ordering.Domain.AggregatesModel.OrderAggregate;

public class OrderItem : Entity
{
    public int ProductId { get; private set; }
    public string ProductName { get; private set; }
    public decimal UnitPrice { get; private set; }
    public int Units { get; private set; }

    public OrderItem(int productId, string productName, decimal unitPrice, int units = 1)
    {
        if (units <= 0) throw new OrderingDomainException("Invalid number of units");
        ProductId = productId;
        ProductName = productName;
        UnitPrice = unitPrice;
        Units = units;
    }

    public void AddUnits(int units) => Units += units;
}
