using System.Text.RegularExpressions;

namespace Banking.Domain.ValueObjects;

public sealed record Iban
{
    public string Value { get; }

    public Iban(string value)
    {
        var v = value.Replace(" ", "").ToUpperInvariant();
        if (!Regex.IsMatch(v, "^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$")) throw new ArgumentException("IBAN");
        Value = v;
    }

    public override string ToString() => Value;
}
