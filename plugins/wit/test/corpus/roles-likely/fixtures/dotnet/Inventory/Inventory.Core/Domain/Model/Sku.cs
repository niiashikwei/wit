namespace Inventory.Core.Domain.Model;

public sealed record Sku
{
    public string Code { get; }

    public Sku(string code) => Code = string.IsNullOrWhiteSpace(code) ? throw new ArgumentException("sku") : code.Trim().ToUpperInvariant();
}
