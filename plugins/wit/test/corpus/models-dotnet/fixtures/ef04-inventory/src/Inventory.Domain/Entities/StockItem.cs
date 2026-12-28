using System.ComponentModel.DataAnnotations;
using Inventory.Domain.Common;

namespace Inventory.Domain.Entities;

public class StockItem : BaseEntity
{
    public Guid WarehouseId { get; set; }

    public Warehouse Warehouse { get; set; } = null!;

    public Guid ProductId { get; set; }

    [MaxLength(32)]
    public string Sku { get; set; } = string.Empty;

    public int Quantity { get; set; }

    [ConcurrencyCheck]
    public uint Version { get; set; }
}
