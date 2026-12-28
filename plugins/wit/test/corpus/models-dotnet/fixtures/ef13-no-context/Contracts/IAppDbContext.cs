using Microsoft.EntityFrameworkCore;

namespace Legacy.Contracts
{
    public interface IAppDbContext
    {
        DbSet<Invoice> Invoices { get; }
        Task<int> SaveChangesAsync(CancellationToken cancellationToken);
    }

    public class FakeAppDbContext : IAppDbContext
    {
        public DbSet<Invoice> Invoices { get; set; }
        public Task<int> SaveChangesAsync(CancellationToken cancellationToken) => Task.FromResult(0);
    }

    public class Invoice
    {
        public int Id { get; set; }
        public string Number { get; set; }
    }

    public class JsonInvoice
    {
        [System.Text.Json.Serialization.JsonPropertyName("id")]
        public int Id { get; set; }
    }

    public class ReportStore
    {
        public List<Invoice> Invoices { get; set; } = new();
    }
}
