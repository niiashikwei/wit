using System.ComponentModel.DataAnnotations.Schema;
using Inventory.Domain.Common;

namespace Inventory.Domain.Entities;

public class Supplier : BaseEntity
{
    public string Name { get; set; } = string.Empty;

    [Column("contact_email")]
    public string? ContactEmail { get; set; }

    public double Rating { get; set; }
}
