using Inventory.Core.Domain.Model;

namespace Inventory.Core.Application;

public class StockQueryService
{
    public int TotalOnHand(IEnumerable<Warehouse> warehouses, ProductId product) => warehouses.Sum(w => w.OnHand(product).Units);
}
