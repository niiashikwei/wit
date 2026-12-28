using Banking.Domain.Entities;
using Banking.Domain.ValueObjects;

namespace Banking.Domain.Repositories;

public interface ICustomerRepository
{
    Task<Customer?> GetAsync(CustomerId id, CancellationToken ct = default);
}
