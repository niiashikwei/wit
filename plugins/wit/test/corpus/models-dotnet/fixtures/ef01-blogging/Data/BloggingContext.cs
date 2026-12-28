using Microsoft.EntityFrameworkCore;
using Blogging.Models;

namespace Blogging.Data;

public class BloggingContext : DbContext
{
    public DbSet<Blog> Blogs { get; set; }
    public DbSet<Post> Posts { get; set; }

    // public DbSet<Draft> Drafts { get; set; }

    protected override void OnConfiguring(DbContextOptionsBuilder options)
        => options.UseSqlServer("Server=db;Database=blogging;User Id=sa;Password=hunter2;");
}
