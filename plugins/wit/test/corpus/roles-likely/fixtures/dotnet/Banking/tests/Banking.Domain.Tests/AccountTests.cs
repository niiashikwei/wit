using Banking.Domain.Entities;
using Banking.Domain.ValueObjects;
using Xunit;

namespace Banking.Domain.Tests;

public class AccountTests
{
    [Fact]
    public void Withdrawing_more_than_the_balance_throws()
    {
        var a = new Account(AccountId.New(), new Iban("DE89370400440532013000"), new CustomerId(Guid.NewGuid()), "EUR");
        Assert.ThrowsAny<Exception>(() => a.Withdraw(new Money(1m, "EUR")));
    }
}
