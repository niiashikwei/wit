using Banking.Domain.Exceptions;
using Banking.Domain.ValueObjects;

namespace Banking.Domain.Entities;

public partial class Account
{
    public AccountId Id { get; }
    public Iban Iban { get; }
    public CustomerId Owner { get; }
    public Money Balance { get; private set; }

    public Account(AccountId id, Iban iban, CustomerId owner, string currency)
    {
        Id = id;
        Iban = iban;
        Owner = owner;
        Balance = Money.Zero(currency);
    }

    public void Withdraw(Money amount)
    {
        if (Balance.Amount < amount.Amount) throw new InsufficientFundsException(Id);
        Balance = Balance - amount;
    }

    public void Deposit(Money amount) => Balance = Balance + amount;
}
