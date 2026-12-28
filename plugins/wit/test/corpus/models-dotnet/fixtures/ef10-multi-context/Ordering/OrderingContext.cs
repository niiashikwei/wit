using Microsoft.EntityFrameworkCore;

namespace Store.Ordering
{
    public class OrderingContext : BaseContext
    {
        public OrderingContext(DbContextOptions<OrderingContext> options) : base(options) { }

        public DbSet<Basket> Baskets { get; set; }
        public DbSet<BasketLine> BasketLines { get; set; }
    }

    public class Basket
    {
        public Guid Id { get; set; }
        public string BuyerId { get; set; }
        public List<BasketLine> Lines { get; set; } = new();
    }

    public class BasketLine
    {
        public int Id { get; set; }
        public Guid BasketId { get; set; }
        public int CatalogItemId { get; set; }
        public int Quantity { get; set; }
    }
}
