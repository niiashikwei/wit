using Inventory.Core.Domain.Model;

namespace Inventory.Core.Domain;

public class StockAllocationService
{
    public Warehouse? Choose(IEnumerable<Warehouse> warehouses, ProductId product, int units) =>
        warehouses.Where(w => w.OnHand(product).Units >= units).OrderByDescending(w => w.OnHand(product).Units).FirstOrDefault();
}
