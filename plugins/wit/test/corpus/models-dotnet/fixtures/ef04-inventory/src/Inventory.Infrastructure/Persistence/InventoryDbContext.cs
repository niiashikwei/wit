using System.Reflection;
using Inventory.Domain.Entities;
using Inventory.Domain.Reports;
using Microsoft.EntityFrameworkCore;

namespace Inventory.Infrastructure.Persistence;

public class InventoryDbContext : DbContext
{
    public InventoryDbContext(DbContextOptions<InventoryDbContext> options) : base(options) { }

    public DbSet<Warehouse> Warehouses => Set<Warehouse>();

    public DbSet<StockItem> StockItems => Set<StockItem>();

    public DbSet<Supplier> Suppliers => Set<Supplier>();

    public DbSet<StockReport> StockReports => Set<StockReport>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(Assembly.GetExecutingAssembly());
        modelBuilder.Entity<StockItem>().ToTable("stock_items");
        base.OnModelCreating(modelBuilder);
    }
}
