using Banking.Domain.Entities;
using Banking.Domain.Repositories;
using Banking.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

namespace Banking.Infrastructure.Persistence;

public class AccountRepository : IAccountRepository
{
    private readonly BankingDbContext _db;

    public AccountRepository(BankingDbContext db) => _db = db;

    public Task<Account?> GetAsync(AccountId id, CancellationToken ct = default) => _db.Accounts.FirstOrDefaultAsync(a => a.Id == id, ct);

    public async Task SaveAsync(Account account, CancellationToken ct = default)
    {
        _db.Update(account);
        await _db.SaveChangesAsync(ct);
    }
}
