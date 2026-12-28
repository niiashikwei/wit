namespace Inventory.Core.Domain.Model;

public class Warehouse
{
    private readonly Dictionary<ProductId, StockQuantity> _stock = new();

    public WarehouseId Id { get; }
    public string City { get; }

    public Warehouse(WarehouseId id, string city) => (Id, City) = (id, city);

    public void Receive(ProductId product, StockQuantity quantity) =>
        _stock[product] = _stock.TryGetValue(product, out var q) ? q.Add(quantity) : quantity;

    public StockQuantity OnHand(ProductId product) => _stock.GetValueOrDefault(product, StockQuantity.None);
}
