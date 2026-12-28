namespace Inventory.Core.Domain.Model;

public readonly record struct StockQuantity(int Units)
{
    public static readonly StockQuantity None = new(0);

    public StockQuantity Add(StockQuantity other) => new(Units + other.Units);

    public StockQuantity Remove(int units) => units <= Units ? new(Units - units) : throw new InvalidOperationException("not enough stock");
}
