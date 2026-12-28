namespace Legacy.Data
{
    using System.Data.Entity;
    using Microsoft.EntityFrameworkCore;

    public partial class LegacyContext : DbContext
    {
        private const string Note = "public DbSet<Fake> Fakes { get; set; }";

        public LegacyContext(DbContextOptions<LegacyContext> options) : base(options)
        {
        }

        public virtual DbSet<Employee> Employees { get; set; }
        public virtual DbSet<Dept> Depts { get; set; }

        /*
        public virtual DbSet<Ghost> Ghosts { get; set; }
        */
    }
}
