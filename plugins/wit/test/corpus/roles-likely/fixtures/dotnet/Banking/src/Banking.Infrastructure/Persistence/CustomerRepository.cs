using Banking.Domain.Entities;
using Banking.Domain.Repositories;
using Banking.Domain.ValueObjects;
using Dapper;
using System.Data;

namespace Banking.Infrastructure.Persistence;

public class CustomerRepository : ICustomerRepository
{
    private readonly IDbConnection _connection;

    public CustomerRepository(IDbConnection connection) => _connection = connection;

    public async Task<Customer?> GetAsync(CustomerId id, CancellationToken ct = default) =>
        await _connection.QuerySingleOrDefaultAsync<Customer>("select * from customers where id = @id", new { id = id.Value });
}
