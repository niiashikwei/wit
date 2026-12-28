using Microsoft.EntityFrameworkCore;
using Cms.Core.Models;

namespace Cms.Core.Data;

public class CmsDbContext : DbContext
{
    public DbSet<Page> Pages => Set<Page>();
    public DbSet<PageTag> PageTag => Set<PageTag>();
    public DbSet<Tag> Tags => Set<Tag>();

    protected override void OnConfiguring(DbContextOptionsBuilder options)
        => options.UseSqlServer("Server=(localdb)\\mssqllocaldb;Database=App;Trusted_Connection=True");
}
