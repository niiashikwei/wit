namespace Ordering.Infrastructure.Repositories;

using Microsoft.EntityFrameworkCore;
using Ordering.Domain.AggregatesModel.OrderAggregate;
using Ordering.Domain.SeedWork;

public class OrderRepository
    : IOrderRepository
{
    private readonly OrderingContext _context;

    public IUnitOfWork UnitOfWork => _context;

    public OrderRepository(OrderingContext context)
    {
        _context = context ?? throw new ArgumentNullException(nameof(context));
    }

    public Order Add(Order order) => _context.Orders.Add(order).Entity;

    public void Update(Order order) => _context.Entry(order).State = EntityState.Modified;

    public async Task<Order> GetAsync(int orderId) => await _context.Orders.FindAsync(orderId);
}
