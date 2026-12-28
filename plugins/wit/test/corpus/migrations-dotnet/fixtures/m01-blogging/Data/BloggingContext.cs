using Microsoft.EntityFrameworkCore;
using Blogging.Models;

namespace Blogging.Data;

public class BloggingContext : DbContext
{
    public DbSet<Blog> Blogs => Set<Blog>();
    public DbSet<Post> Posts => Set<Post>();

    protected override void OnConfiguring(DbContextOptionsBuilder options)
        => options.UseSqlServer("Server=(localdb)\\mssqllocaldb;Database=App;Trusted_Connection=True");
}
