using Microsoft.EntityFrameworkCore;
using Saas.Data.Tenancy;

namespace Saas.Data;

public class TenantDbContext(DbContextOptions<TenantDbContext> options, ITenantSchema schema) : DbContext(options)
{
    public DbSet<Tenant> Tenants => Set<Tenant>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema(schema.Name);
        modelBuilder.Entity<Tenant>().ToTable("Tenants", "admin");
    }
}
