namespace Banking.Domain.ValueObjects;

public readonly record struct TransferId(Guid Value)
{
    public override string ToString() => Value.ToString("N");
}
