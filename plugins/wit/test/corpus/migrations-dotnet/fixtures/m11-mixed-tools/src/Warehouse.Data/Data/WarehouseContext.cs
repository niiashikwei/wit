using Microsoft.EntityFrameworkCore;
using Warehouse.Data.Models;

namespace Warehouse.Data.Data;

public class WarehouseContext : DbContext
{
    public DbSet<Bin> Bins => Set<Bin>();
    public DbSet<StockMovement> StockMovements => Set<StockMovement>();

    protected override void OnConfiguring(DbContextOptionsBuilder options)
        => options.UseSqlServer("Server=(localdb)\\mssqllocaldb;Database=App;Trusted_Connection=True");
}
