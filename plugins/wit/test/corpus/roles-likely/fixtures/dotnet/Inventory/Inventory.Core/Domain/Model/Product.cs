namespace Inventory.Core.Domain.Model;

public class Product
{
    public ProductId Id { get; }
    public Sku Sku { get; }
    public string Name { get; private set; }
    public bool Discontinued { get; private set; }

    public Product(ProductId id, Sku sku, string name)
    {
        Id = id;
        Sku = sku;
        Name = name;
    }

    public void Discontinue() => Discontinued = true;
}
