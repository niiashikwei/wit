using Microsoft.EntityFrameworkCore;
using Ordering.Infrastructure;

namespace Ordering.API.Application.Queries;

public class OrderQueries
{
    private readonly OrderingContext _context;

    public OrderQueries(OrderingContext context) => _context = context;

    public async Task<int> CountForUserAsync(string userId) =>
        await _context.Orders.CountAsync();
}
