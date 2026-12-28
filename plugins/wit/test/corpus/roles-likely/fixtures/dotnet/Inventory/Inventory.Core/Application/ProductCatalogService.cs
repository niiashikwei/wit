using Inventory.Core.Domain;
using Inventory.Core.Domain.Model;

namespace Inventory.Core.Application;

public class ProductCatalogService
{
    private readonly IProductRepository _products;

    public ProductCatalogService(IProductRepository products) => _products = products;

    public async Task<ProductId> AddAsync(int id, string sku, string name)
    {
        var product = new Product(new ProductId(id), new Sku(sku), name);
        await _products.AddAsync(product);
        return product.Id;
    }
}
