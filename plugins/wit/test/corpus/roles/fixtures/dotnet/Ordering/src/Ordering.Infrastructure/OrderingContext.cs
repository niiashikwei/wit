namespace Ordering.Infrastructure;

using Microsoft.EntityFrameworkCore;
using Ordering.Domain.SeedWork;

public class OrderingContext : DbContext, IUnitOfWork
{
    public DbSet<Order> Orders { get; set; }
    public DbSet<Buyer> Buyers { get; set; }

    public OrderingContext(DbContextOptions<OrderingContext> options) : base(options) { }
}
