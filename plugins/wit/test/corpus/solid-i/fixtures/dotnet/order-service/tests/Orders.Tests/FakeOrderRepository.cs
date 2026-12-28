using Orders.Core.Entities;
using Orders.Core.Interfaces;

namespace Orders.Tests;

internal sealed class FakeOrderRepository : IOrderRepository
{
    public List<Order> Orders { get; } = new();

    public Task<Order?> GetByIdAsync(int id, CancellationToken ct = default) => Task.FromResult(Orders.FirstOrDefault(o => o.Id == id));
    public Task<IReadOnlyList<Order>> ListAsync(CancellationToken ct = default) => Task.FromResult<IReadOnlyList<Order>>(Orders);
    public Task<int> CountAsync(CancellationToken ct = default) => throw new NotImplementedException();
    public Task<Order> AddAsync(Order order, CancellationToken ct = default) { Orders.Add(order); return Task.FromResult(order); }
    public Task UpdateAsync(Order order, CancellationToken ct = default) => throw new NotImplementedException();
    public Task DeleteAsync(Order order, CancellationToken ct = default) => throw new NotImplementedException();
    public Task<IReadOnlyList<Order>> ListByCustomerAsync(string customerId, CancellationToken ct = default) => throw new NotImplementedException();
}
