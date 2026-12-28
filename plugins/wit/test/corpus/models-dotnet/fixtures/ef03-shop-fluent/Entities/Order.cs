using System;
using System.Collections.Generic;

namespace Shop.Entities;

public enum OrderStatus
{
    Pending,
    Paid,
    Shipped,
}

public partial class Order
{
    public int OrderId { get; set; }

    public int CustomerId { get; set; }

    public DateTime PlacedAt { get; set; }

    public OrderStatus Status { get; set; }

    public virtual Customer Customer { get; set; } = null!;

    public virtual ICollection<OrderLine> OrderLines { get; set; } = new List<OrderLine>();
}
