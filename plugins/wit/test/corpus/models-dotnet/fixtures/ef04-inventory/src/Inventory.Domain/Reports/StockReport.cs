using Microsoft.EntityFrameworkCore;

namespace Inventory.Domain.Reports;

[Keyless]
public class StockReport
{
    public string Sku { get; set; } = string.Empty;

    public int Total { get; set; }
}
