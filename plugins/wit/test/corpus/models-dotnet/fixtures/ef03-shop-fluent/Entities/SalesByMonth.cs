namespace Shop.Entities;

public partial class SalesByMonth
{
    public DateOnly Month { get; set; }

    public decimal Total { get; set; }
}
