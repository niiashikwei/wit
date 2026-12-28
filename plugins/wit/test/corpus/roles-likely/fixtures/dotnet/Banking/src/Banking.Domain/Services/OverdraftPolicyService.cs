using Banking.Domain.Entities;
using Banking.Domain.ValueObjects;

namespace Banking.Domain.Services;

public class OverdraftPolicyService
{
    private readonly decimal _limit;

    public OverdraftPolicyService(decimal limit) => _limit = limit;

    public bool Allows(Account account, Money amount) => account.Balance.Amount - amount.Amount >= -_limit;
}
