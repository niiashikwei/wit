using Banking.Domain.Entities;
using Banking.Domain.ValueObjects;

namespace Banking.Domain.Repositories;

public interface IAccountRepository
{
    Task<Account?> GetAsync(AccountId id, CancellationToken ct = default);

    Task SaveAsync(Account account, CancellationToken ct = default);
}
