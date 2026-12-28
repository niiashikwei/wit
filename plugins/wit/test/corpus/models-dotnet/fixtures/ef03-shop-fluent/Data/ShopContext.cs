using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore;
using Shop.Entities;

namespace Shop.Data;

public partial class ShopContext : DbContext
{
    public ShopContext(DbContextOptions<ShopContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Customer> Customers { get; set; } = null!;

    public virtual DbSet<Order> Orders { get; set; } = null!;

    public virtual DbSet<OrderLine> OrderLines { get; set; } = null!;

    public virtual DbSet<Product> Products { get; set; } = null!;

    public virtual DbSet<SalesByMonth> SalesByMonths { get; set; } = null!;

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Customer>(entity =>
        {
            entity.ToTable("customer", "sales");

            entity.HasIndex(e => e.Email, "ix_customer_email").IsUnique();

            entity.Property(e => e.CustomerId).HasColumnName("customer_id");
            entity.Property(e => e.Email)
                .HasMaxLength(256)
                .HasColumnName("email");
            entity.Property(e => e.DisplayName).HasColumnName("display_name");
            entity.Ignore(e => e.LastSeenLocal);
        });

        modelBuilder.Entity<Order>(entity =>
        {
            entity.ToTable("order", "sales");

            entity.Property(e => e.OrderId).HasColumnName("order_id");
            entity.Property(e => e.CustomerId).HasColumnName("customer_id");
            entity.Property(e => e.PlacedAt)
                .HasDefaultValueSql("now()")
                .HasColumnName("placed_at");
            entity.Property(e => e.Status)
                .HasConversion<string>()
                .HasColumnName("status");

            entity.HasOne(d => d.Customer).WithMany(p => p.Orders)
                .HasForeignKey(d => d.CustomerId)
                .HasConstraintName("fk_order_customer");
        });

        modelBuilder.Entity<OrderLine>(entity =>
        {
            entity.ToTable("order_line", "sales");

            entity.HasKey(e => new { e.OrderId, e.LineNo });

            entity.Property(e => e.OrderId).HasColumnName("order_id");
            entity.Property(e => e.LineNo).HasColumnName("line_no");
            entity.Property(e => e.ProductId).HasColumnName("product_id");
            entity.Property(e => e.Quantity).HasColumnName("quantity");
            entity.Property(e => e.UnitPrice)
                .HasPrecision(12, 2)
                .HasColumnName("unit_price");
        });

        modelBuilder.Entity<Product>(entity =>
        {
            entity.ToTable("product", "catalog");

            entity.Property(e => e.ProductId).HasColumnName("product_id");
            entity.Property(e => e.Sku).HasColumnName("sku");
            entity.Property(e => e.Name).HasColumnName("name");
            entity.Property(e => e.Price).HasColumnName("price");
            entity.Property(e => e.RowVersion)
                .IsRowVersion()
                .HasColumnName("row_version");
        });

        modelBuilder.Entity<SalesByMonth>(entity =>
        {
            entity
                .HasNoKey()
                .ToView("v_sales_by_month", "sales");

            entity.Property(e => e.Month).HasColumnName("month");
            entity.Property(e => e.Total).HasColumnName("total");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
