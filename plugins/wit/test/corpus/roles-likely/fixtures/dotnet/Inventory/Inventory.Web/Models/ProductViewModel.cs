namespace Inventory.Web.Models;

public class ProductViewModel
{
    public int Id { get; set; }
    public string Sku { get; set; } = "";
    public string Name { get; set; } = "";
    public int OnHand { get; set; }
}
