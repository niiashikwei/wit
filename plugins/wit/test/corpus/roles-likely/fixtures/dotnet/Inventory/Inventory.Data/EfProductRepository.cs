using Inventory.Core.Domain;
using Inventory.Core.Domain.Model;
using Microsoft.EntityFrameworkCore;

namespace Inventory.Data;

public class EfProductRepository : IProductRepository
{
    private readonly InventoryDbContext _db;

    public EfProductRepository(InventoryDbContext db) => _db = db;

    public Task<Product?> FindAsync(ProductId id) => _db.Products.FirstOrDefaultAsync(p => p.Id == id);

    public Task<Product?> FindBySkuAsync(Sku sku) => _db.Products.FirstOrDefaultAsync(p => p.Sku == sku);

    public async Task AddAsync(Product product)
    {
        _db.Products.Add(product);
        await _db.SaveChangesAsync();
    }
}
