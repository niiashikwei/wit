using Inventory.Core.Domain;
using Inventory.Core.Domain.Model;

namespace Inventory.Core.Application;

public class ReceiveStockService
{
    private readonly IProductRepository _products;

    public ReceiveStockService(IProductRepository products) => _products = products;

    public async Task ReceiveAsync(Warehouse warehouse, string sku, int units)
    {
        var product = await _products.FindBySkuAsync(new Sku(sku)) ?? throw new KeyNotFoundException(sku);
        warehouse.Receive(product.Id, new StockQuantity(units));
    }
}
