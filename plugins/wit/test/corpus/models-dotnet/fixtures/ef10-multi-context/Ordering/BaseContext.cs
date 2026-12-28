using Microsoft.EntityFrameworkCore;

namespace Store.Ordering
{
    public abstract class BaseContext : DbContext
    {
        protected BaseContext(DbContextOptions options) : base(options) { }

        public DbSet<AuditLog> AuditLogs { get; set; }
    }

    public class AuditLog
    {
        public long Id { get; set; }
        public string Action { get; set; }
        public DateTime At { get; set; }
        public string? UserName { get; set; }
    }
}
