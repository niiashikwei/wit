using Microsoft.EntityFrameworkCore;
using Shop.Infrastructure.Models;

namespace Shop.Infrastructure.Data;

public class ShopDbContext : DbContext
{
    public DbSet<category> categories => Set<category>();
    public DbSet<change_log> audit_entries => Set<change_log>();
    public DbSet<customer> customers => Set<customer>();
    public DbSet<order> orders => Set<order>();
    public DbSet<order_line> order_lines => Set<order_line>();
    public DbSet<product> products => Set<product>();

    protected override void OnConfiguring(DbContextOptionsBuilder options)
        => options.UseNpgsql("Host=localhost;Database=shop;Username=shop;Password=hunter2-not-stored");

    protected override void OnModelCreating(ModelBuilder b) => b.HasDefaultSchema("shop");
}
