using Microsoft.EntityFrameworkCore;
using Billing.Infrastructure.Models;

namespace Billing.Infrastructure.Data;

public class BillingDbContext : DbContext
{
    public DbSet<Account> Accounts => Set<Account>();
    public DbSet<CreditNote> CreditNotes => Set<CreditNote>();
    public DbSet<Invoice> Invoices => Set<Invoice>();
    public DbSet<Payment> Receipts => Set<Payment>();

    protected override void OnConfiguring(DbContextOptionsBuilder options)
        => options.UseSqlServer("Server=(localdb)\\mssqllocaldb;Database=App;Trusted_Connection=True");
}
