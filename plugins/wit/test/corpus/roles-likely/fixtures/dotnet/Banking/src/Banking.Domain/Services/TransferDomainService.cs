using Banking.Domain.Entities;
using Banking.Domain.ValueObjects;

namespace Banking.Domain.Services;

public class TransferDomainService
{
    public Transfer Execute(Account from, Account to, Money amount)
    {
        from.Withdraw(amount);
        to.Deposit(amount);
        return new Transfer(new TransferId(Guid.NewGuid()), from.Id, to.Id, amount);
    }
}
