using Library.Model;
using Microsoft.EntityFrameworkCore;

namespace Library.Data
{
    public class LibraryContext : DbContext
    {
        public LibraryContext(DbContextOptions<LibraryContext> options) : base(options) { }

        public DbSet<LibraryItem> Items { get; set; }
        public DbSet<Book> Books { get; set; }
        public DbSet<Dvd> Dvds { get; set; }
        public DbSet<Member> Members { get; set; }
        public DbSet<Loan> Loans { get; set; }
        public DbSet<Branch> Branches { get; set; }
    }
}
