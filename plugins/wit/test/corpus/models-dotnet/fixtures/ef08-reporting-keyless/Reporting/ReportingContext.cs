using Microsoft.EntityFrameworkCore;
using Reporting.Model;

namespace Reporting
{
    public class ReportingContext : DbContext
    {
        public ReportingContext(DbContextOptions<ReportingContext> options) : base(options) { }

        public DbSet<Region> Regions { get; set; }
        public DbSet<Store> Stores { get; set; }
        public DbSet<Sale> Sales { get; set; }
        public DbSet<RegionTotal> RegionTotals { get; set; }
        public DbSet<TopProduct> TopProducts { get; set; }
        public DbSet<DailyStat> DailyStats { get; set; }
        public DbSet<MonthlyRollup> MonthlyRollups { get; set; }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RegionTotal>(eb =>
            {
                eb.HasNoKey();
                eb.ToView("View_RegionTotals");
                eb.Property(v => v.RegionName).HasColumnName("Name");
            });

            modelBuilder.Entity<TopProduct>()
                .ToSqlQuery(@"SELECT p.Name, SUM(s.Amount) AS Units FROM Sales s JOIN Products p ON p.Id = s.ProductId GROUP BY p.Name")
                .HasNoKey();

            modelBuilder.Entity<DailyStat>().HasNoKey().ToFunction("daily_stats");

            modelBuilder.Ignore<ImportBatch>();

            modelBuilder.Entity<Sale>().ToTable("fact_sales", schema: "dw");
        }
    }
}
