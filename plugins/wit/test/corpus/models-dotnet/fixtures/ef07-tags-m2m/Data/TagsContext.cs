using Microsoft.EntityFrameworkCore;
using Publishing.Domain;

namespace Publishing.Data;

public class TagsContext : DbContext
{
    public TagsContext(DbContextOptions<TagsContext> options) : base(options) { }

    public DbSet<Article> Articles { get; set; } = default!;
    public DbSet<Tag> Tags { get; set; } = default!;
    public DbSet<Author> Authors { get; set; } = default!;
    public DbSet<ArticleAuthor> ArticleAuthors { get; set; } = default!;

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ArticleAuthor>()
            .HasKey(x => new { x.ArticleId, x.AuthorId });
    }
}
