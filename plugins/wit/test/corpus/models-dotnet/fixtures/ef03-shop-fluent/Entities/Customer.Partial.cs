using System.ComponentModel.DataAnnotations.Schema;

namespace Shop.Entities;

public partial class Customer
{
    public string NormalizedEmail => Email.ToUpperInvariant();

    [NotMapped]
    public bool IsVip { get; set; }
}
