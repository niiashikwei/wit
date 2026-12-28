using System.Linq;
using Microsoft.EntityFrameworkCore;

namespace Store.Catalog
{
    public class ItemRepository
    {
        private readonly CatalogContext _db;

        public ItemRepository(CatalogContext db) => _db = db;

        public IQueryable<Item> Cheap => _db.Items.Where(i => i.Price < 5);

        public DbSet<Item> All => _db.Items;
    }
}
