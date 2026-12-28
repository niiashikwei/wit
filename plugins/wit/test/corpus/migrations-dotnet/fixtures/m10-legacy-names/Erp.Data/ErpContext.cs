using Microsoft.EntityFrameworkCore;

namespace Legacy.Erp.Data;

public class ErpContext : DbContext
{
    public DbSet<Customer> Customers => Set<Customer>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Customer>(e =>
        {
            e.ToTable("tbl Customer");
            e.Property(c => c.CustomerName).HasColumnName("Customer Name");
            e.Property(c => c.CreditLimit).HasColumnName("Credit Limit").HasColumnType("money");
        });
    }
}

public class Customer
{
    public int CustID { get; set; }
    public string CustomerName { get; set; } = "";
    public decimal? CreditLimit { get; set; }
}
