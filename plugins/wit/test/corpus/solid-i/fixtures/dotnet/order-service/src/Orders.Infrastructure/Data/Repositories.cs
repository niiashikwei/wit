using Microsoft.EntityFrameworkCore;
using Orders.Core.Entities;
using Orders.Core.Interfaces;

namespace Orders.Infrastructure.Data;

public class EfOrderRepository : IOrderRepository
{
    private readonly OrdersDbContext _db;

    public EfOrderRepository(OrdersDbContext db) => _db = db;

    public Task<Order?> GetByIdAsync(int id, CancellationToken ct = default) => _db.Orders.FindAsync(new object[] { id }, ct).AsTask();

    public async Task<IReadOnlyList<Order>> ListAsync(CancellationToken ct = default) => await _db.Orders.AsNoTracking().ToListAsync(ct);

    public Task<int> CountAsync(CancellationToken ct = default) => _db.Orders.CountAsync(ct);

    public async Task<Order> AddAsync(Order order, CancellationToken ct = default)
    {
        _db.Orders.Add(order);
        await _db.SaveChangesAsync(ct);
        return order;
    }

    public async Task UpdateAsync(Order order, CancellationToken ct = default)
    {
        _db.Entry(order).State = EntityState.Modified;
        await _db.SaveChangesAsync(ct);
    }

    public async Task DeleteAsync(Order order, CancellationToken ct = default)
    {
        _db.Orders.Remove(order);
        await _db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<Order>> ListByCustomerAsync(string customerId, CancellationToken ct = default) =>
        await _db.Orders.Where(o => o.CustomerId == customerId).ToListAsync(ct);
}

public class DapperOrderRepository : IOrderRepository
{
    private readonly IDbConnectionFactory _connections;

    public DapperOrderRepository(IDbConnectionFactory connections)
    {
        _connections = connections;
    }

    public async Task<Order?> GetByIdAsync(int id, CancellationToken ct = default)
    {
        using var conn = _connections.Open();
        return await conn.QuerySingleOrDefaultAsync<Order>("select * from orders where id = @id", new { id });
    }

    public async Task<IReadOnlyList<Order>> ListAsync(CancellationToken ct = default)
    {
        using var conn = _connections.Open();
        return (await conn.QueryAsync<Order>("select * from orders")).ToList();
    }

    public Task<int> CountAsync(CancellationToken ct = default)
    {
        throw new NotImplementedException();
    }

    public async Task<Order> AddAsync(Order order, CancellationToken ct = default)
    {
        using var conn = _connections.Open();
        order.Id = await conn.ExecuteScalarAsync<int>("insert into orders (customer_id, total) values (@CustomerId, @Total) returning id", order);
        return order;
    }

    public Task UpdateAsync(Order order, CancellationToken ct = default)
    {
        throw new NotImplementedException();
    }

    public Task DeleteAsync(Order order, CancellationToken ct = default)
    {
        throw new NotImplementedException();
    }

    public Task<IReadOnlyList<Order>> ListByCustomerAsync(string customerId, CancellationToken ct = default)
    {
        throw new NotImplementedException();
    }
}
