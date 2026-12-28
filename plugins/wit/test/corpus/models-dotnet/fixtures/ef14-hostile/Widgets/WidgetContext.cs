using Widgets.Model;

namespace Widgets.Data
{
    public class WidgetContext : Microsoft.EntityFrameworkCore.DbContext
    {
        public Microsoft.EntityFrameworkCore.DbSet<global::Widgets.Model.Widget> Widgets { get; set; }
        public DbSet<Größe> Größen { get; set; }
        public DbSet<@event> Events { get; set; }

        private const string Sql = """
            CREATE TABLE ghosts (id int);
            public DbSet<Ghost> Ghosts { get; set; }
            """;

        public string Describe() => $"{nameof(Widgets)}: {{ DbSet<Fake> }}";
    }
}
