using Inventory.Domain.Common;
using Inventory.Domain.ValueObjects;

namespace Inventory.Domain.Entities;

public class Warehouse : BaseEntity
{
    public string Code { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    public Address Address { get; set; } = new();

    public ICollection<StockItem> Items { get; private set; } = new List<StockItem>();
}
