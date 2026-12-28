using Inventory.Core.Domain.Model;
using Microsoft.EntityFrameworkCore;

namespace Inventory.Data;

public class InventoryDbContext : DbContext
{
    public DbSet<Product> Products => Set<Product>();

    public InventoryDbContext(DbContextOptions<InventoryDbContext> options) : base(options) { }
}
