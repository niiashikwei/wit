using System;
using System.Collections.Generic;

namespace Shop.Entities;

public partial class Customer
{
    public int CustomerId { get; set; }

    public string Email { get; set; } = null!;

    public string? DisplayName { get; set; }

    public DateTime LastSeenLocal { get; set; }

    public virtual ICollection<Order> Orders { get; set; } = new List<Order>();
}
