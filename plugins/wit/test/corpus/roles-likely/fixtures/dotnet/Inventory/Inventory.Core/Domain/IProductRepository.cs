using Inventory.Core.Domain.Model;

namespace Inventory.Core.Domain;

public interface IProductRepository
{
    Task<Product?> FindAsync(ProductId id);
    Task<Product?> FindBySkuAsync(Sku sku);
    Task AddAsync(Product product);
}
