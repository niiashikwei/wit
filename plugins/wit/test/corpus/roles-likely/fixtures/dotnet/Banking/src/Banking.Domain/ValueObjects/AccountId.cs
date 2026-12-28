namespace Banking.Domain.ValueObjects;

public readonly record struct AccountId(Guid Value)
{
    public static AccountId New() => new(Guid.NewGuid());
}
