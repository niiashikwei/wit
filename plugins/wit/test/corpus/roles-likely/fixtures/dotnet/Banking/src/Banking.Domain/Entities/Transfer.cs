using Banking.Domain.ValueObjects;

namespace Banking.Domain.Entities;

public class Transfer
{
    public TransferId Id { get; }
    public AccountId From { get; }
    public AccountId To { get; }
    public Money Amount { get; }
    public DateTimeOffset? CompletedAt { get; private set; }

    public Transfer(TransferId id, AccountId from, AccountId to, Money amount)
    {
        if (from == to) throw new ArgumentException("same account");
        (Id, From, To, Amount) = (id, from, to, amount);
    }

    public void Complete(DateTimeOffset at) => CompletedAt = at;
}
