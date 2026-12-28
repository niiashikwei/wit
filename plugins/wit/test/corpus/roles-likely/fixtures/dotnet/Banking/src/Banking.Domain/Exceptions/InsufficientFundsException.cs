using Banking.Domain.ValueObjects;

namespace Banking.Domain.Exceptions;

public class InsufficientFundsException : Exception
{
    public InsufficientFundsException(AccountId id) : base($"account {id} has insufficient funds") { }
}
