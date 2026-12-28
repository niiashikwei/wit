namespace Inventory.Core.Domain.Model;

public readonly record struct WarehouseId(string Code)
{
    public override string ToString() => Code;
}
