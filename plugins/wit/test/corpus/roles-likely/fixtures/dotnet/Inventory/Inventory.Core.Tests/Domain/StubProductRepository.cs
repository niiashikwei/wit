using Inventory.Core.Domain;
using Inventory.Core.Domain.Model;

namespace Inventory.Core.Tests.Domain;

public class StubProductRepository : IProductRepository
{
    public Task<Product?> FindAsync(ProductId id) => Task.FromResult<Product?>(null);
    public Task<Product?> FindBySkuAsync(Sku sku) => Task.FromResult<Product?>(new Product(new ProductId(1), sku, "stub"));
    public Task AddAsync(Product product) => Task.CompletedTask;
}
