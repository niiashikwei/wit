using Banking.Domain.Entities;
using Banking.Domain.Repositories;
using Banking.Domain.ValueObjects;

namespace Banking.Domain.Tests.Fakes;

public class FakeAccountRepository : IAccountRepository
{
    public Dictionary<AccountId, Account> Saved { get; } = new();

    public Task<Account?> GetAsync(AccountId id, CancellationToken ct = default) => Task.FromResult(Saved.GetValueOrDefault(id));

    public Task SaveAsync(Account account, CancellationToken ct = default)
    {
        Saved[account.Id] = account;
        return Task.CompletedTask;
    }
}
