using Inventory.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Inventory.Infrastructure.Persistence.Configurations;

public class WarehouseConfiguration : IEntityTypeConfiguration<Warehouse>
{
    public void Configure(EntityTypeBuilder<Warehouse> builder)
    {
        builder.ToTable("warehouses");

        builder.HasKey(w => w.Id);

        builder.Property(w => w.Code)
            .HasMaxLength(16)
            .IsRequired();

        builder.OwnsOne(w => w.Address, a =>
        {
            a.Property(p => p.Street).HasMaxLength(200);
            a.Property(p => p.PostalCode).HasMaxLength(12);
        });

        builder.HasMany(w => w.Items)
            .WithOne(i => i.Warehouse)
            .HasForeignKey(i => i.WarehouseId);
    }
}
